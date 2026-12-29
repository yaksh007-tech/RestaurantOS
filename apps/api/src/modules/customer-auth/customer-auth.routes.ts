import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { env } from '../../config/env.js';
import { authenticateCustomer, signCustomerAccessToken } from '../../middleware/customerAuth.js';
import { generateOpaqueToken, sha256 } from '../../utils/crypto.js';
import { NotFoundError, UnauthorizedError, ValidationError } from '../../utils/errors.js';

export const customerAuthRouter = Router();

const guestSessionSchema = z.object({
  restaurantSlug: z.string().trim().toLowerCase().min(2),
  fullName: z.string().trim().min(2, 'Please enter your name').max(150),
  phone: z.string().trim().min(10).max(20),
});

/**
 * Normalizes an Indian mobile number to +91XXXXXXXXXX.
 * Accepts 9876543210, 09876543210, 919876543210 and +919876543210,
 * with optional spaces or hyphens. Returns null for anything else.
 */
function normalizeIndianMobile(raw: string): string | null {
  const cleaned = raw.replace(/[\s()-]/g, '');
  const match = cleaned.match(/^(?:\+91|91|0)?([6-9]\d{9})$/);
  return match ? `+91${match[1]}` : null;
}

/**
 * Starts a guest ordering session from the guest's name and mobile number.
 * The table QR token (validated when joining a table session) is the
 * proof that the guest is seated at the table, so no verification code
 * is required to order.
 */
customerAuthRouter.post('/guest', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { restaurantSlug, fullName, phone } = guestSessionSchema.parse(req.body);
    const normalizedPhone = normalizeIndianMobile(phone);
    if (!normalizedPhone) {
      throw new ValidationError('Please enter a valid 10-digit mobile number.');
    }

    const restaurant = await prisma.restaurant.findUnique({
      where: { slug: restaurantSlug },
      select: { id: true, status: true },
    });
    if (!restaurant || restaurant.status === 'SUSPENDED') {
      throw new NotFoundError('Restaurant not found');
    }

    const nationalNumber = normalizedPhone.slice(3);
    // Reuse an existing customer record even if the number was stored in
    // a different format previously, so order history stays attached.
    const existingCustomer = await prisma.customer.findFirst({
      where: {
        restaurantId: restaurant.id,
        phone: {
          in: [normalizedPhone, nationalNumber, `91${nationalNumber}`, `0${nationalNumber}`],
        },
      },
    });

    const refreshToken = generateOpaqueToken(32);
    const refreshTokenHash = sha256(refreshToken);
    const sessionExpires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const { customer, session } = await prisma.$transaction(async (tx) => {
      const cust = existingCustomer
        ? await tx.customer.update({
            where: { id: existingCustomer.id },
            data: { fullName },
          })
        : await tx.customer.create({
            data: {
              restaurantId: restaurant.id,
              phone: normalizedPhone,
              fullName,
              phoneVerified: false,
            },
          });

      const sess = await tx.customerSession.create({
        data: {
          restaurantId: restaurant.id,
          customerId: cust.id,
          refreshTokenHash,
          expiresAt: sessionExpires,
        },
      });

      return { customer: cust, session: sess };
    });

    const accessToken = signCustomerAccessToken({
      customerId: customer.id,
      sessionId: session.id,
      restaurantId: restaurant.id,
      phone: customer.phone,
    });

    res.cookie('ros_customer_refresh', refreshToken, {
      httpOnly: true,
      secure: env.COOKIE_SECURE,
      sameSite: env.COOKIE_SAME_SITE,
      expires: sessionExpires,
      path: '/api/v1/customer/auth',
    });

    res.json({
      success: true,
      data: {
        accessToken,
        customer: {
          id: customer.id,
          phone: customer.phone,
          fullName: customer.fullName,
          restaurantId: restaurant.id,
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

customerAuthRouter.post('/refresh', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rawToken = req.cookies?.ros_customer_refresh;
    if (!rawToken || typeof rawToken !== 'string') {
      throw new UnauthorizedError('Customer refresh cookie missing');
    }

    const restaurantSlug = typeof req.body?.restaurantSlug === 'string' ? req.body.restaurantSlug.trim().toLowerCase() : '';
    const tokenHash = sha256(rawToken);
    const existing = await prisma.customerSession.findUnique({
      where: { refreshTokenHash: tokenHash },
      include: {
        customer: {
          include: { restaurant: { select: { id: true, slug: true, status: true } } },
        },
      },
    });

    if (
      !existing ||
      existing.revokedAt ||
      existing.expiresAt < new Date() ||
      existing.customer.restaurant.status === 'SUSPENDED' ||
      (restaurantSlug && existing.customer.restaurant.slug !== restaurantSlug)
    ) {
      throw new UnauthorizedError('Customer session expired or invalid');
    }

    const newRefreshToken = generateOpaqueToken(32);
    const newRefreshHash = sha256(newRefreshToken);
    const sessionExpires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const newSession = await prisma.$transaction(async (tx) => {
      await tx.customerSession.update({
        where: { id: existing.id },
        data: { revokedAt: new Date() },
      });
      return tx.customerSession.create({
        data: {
          restaurantId: existing.restaurantId,
          customerId: existing.customerId,
          refreshTokenHash: newRefreshHash,
          expiresAt: sessionExpires,
        },
      });
    });

    const accessToken = signCustomerAccessToken({
      customerId: existing.customer.id,
      sessionId: newSession.id,
      restaurantId: existing.restaurantId,
      phone: existing.customer.phone,
    });

    res.cookie('ros_customer_refresh', newRefreshToken, {
      httpOnly: true,
      secure: env.COOKIE_SECURE,
      sameSite: env.COOKIE_SAME_SITE,
      expires: sessionExpires,
      path: '/api/v1/customer/auth',
    });

    res.json({
      success: true,
      data: {
        accessToken,
        customer: {
          id: existing.customer.id,
          phone: existing.customer.phone,
          fullName: existing.customer.fullName,
          restaurantId: existing.restaurantId,
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

customerAuthRouter.get('/me', authenticateCustomer, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const customer = await prisma.customer.findFirst({
      where: {
        id: req.customerAuth!.customerId,
        restaurantId: req.customerAuth!.restaurantId,
      },
      select: { id: true, phone: true, fullName: true, restaurantId: true },
    });
    res.json({ success: true, data: { customer } });
  } catch (err) {
    next(err);
  }
});

customerAuthRouter.post('/logout', authenticateCustomer, async (req: Request, res: Response, next: NextFunction) => {
  try {
    await prisma.customerSession.updateMany({
      where: { id: req.customerAuth!.sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    res.clearCookie('ros_customer_refresh', { path: '/api/v1/customer/auth' });
    res.json({ success: true, data: { loggedOut: true } });
  } catch (err) {
    next(err);
  }
});
