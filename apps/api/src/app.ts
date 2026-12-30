import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { env } from './config/env.js';
import { errorHandler } from './middleware/errorHandler.js';
import { healthRouter } from './modules/health/health.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { publicTenantRouter, restaurantRouter } from './modules/tenant/tenant.routes.js';
import { staffRouter } from './modules/staff/staff.routes.js';
import { adminRouter } from './modules/admin/admin.routes.js';
import { onboardingRouter } from './modules/onboarding/onboarding.routes.js';
import { branchesRouter } from './modules/branches/branches.routes.js';
import { domainsRouter } from './modules/domains/domains.routes.js';
import { publicQrRouter, tablesRouter } from './modules/tables/tables.routes.js';
import { menuRouter, publicMenuRouter } from './modules/menu/menu.routes.js';
import { customerAuthRouter } from './modules/customer-auth/customer-auth.routes.js';
import { cartRouter } from './modules/cart/cart.routes.js';
import { sessionsRouter } from './modules/sessions/sessions.routes.js';
import { ordersRouter } from './modules/orders/orders.routes.js';
import { kdsRouter } from './modules/kds/kds.routes.js';
import { billingRouter } from './modules/billing/billing.routes.js';
import { paymentsRouter } from './modules/payments/payments.routes.js';
import { feedbackRouter } from './modules/feedback/feedback.routes.js';
import { analyticsRouter } from './modules/analytics/analytics.routes.js';
import { subscriptionsRouter } from './modules/subscriptions/subscriptions.routes.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      // Same values helmet already sent by default; pinned explicitly so
      // every response keeps them regardless of helmet default changes.
      hsts: { maxAge: 31536000, includeSubDomains: true },
      noSniff: true,
      frameguard: { action: 'sameorigin' },
      referrerPolicy: { policy: 'no-referrer' },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          // Google Identity Services sign-in script (accounts.google.com/gsi/client).
          scriptSrc: ["'self'", 'https://accounts.google.com'],
          // 'unsafe-inline' is required for React inline styles and the
          // Google sign-in button; scripts stay strict (no unsafe-inline).
          // fonts.googleapis.com serves the Inter stylesheet in index.html.
          styleSrc: [
            "'self'",
            "'unsafe-inline'",
            'https://accounts.google.com',
            'https://fonts.googleapis.com',
          ],
          // https: allows tenant-supplied menu/branding image URLs.
          imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
          mediaSrc: ["'self'", 'data:', 'blob:', 'https:'],
          // Same-origin API + socket.io (wss), plus Google sign-in.
          connectSrc: [
            "'self'",
            'https://accounts.google.com',
            'wss://restaurantos-os13.onrender.com',
          ],
          frameSrc: ['https://accounts.google.com'],
          fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
          workerSrc: ["'self'", 'blob:'],
          manifestSrc: ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
        },
      },
    }),
  );

  // Helmet does not send Permissions-Policy; set it on every response.
  // The app uses none of these device APIs; payment/fullscreen stay
  // available to the app itself so checkout and dashboard use keep working.
  app.use((_req, res, next) => {
    res.setHeader(
      'Permissions-Policy',
      [
        'accelerometer=()',
        'autoplay=(self)',
        'bluetooth=()',
        'browsing-topics=()',
        'camera=()',
        'display-capture=()',
        'fullscreen=(self)',
        'geolocation=()',
        'gyroscope=()',
        'interest-cohort=()',
        'magnetometer=()',
        'microphone=()',
        'midi=()',
        'payment=(self)',
        'serial=()',
        'usb=()',
      ].join(', '),
    );
    next();
  });

  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow non-browser / same-origin requests and configured origins (including Netlify)
        if (
          !origin ||
          env.corsOriginsList.includes(origin) ||
          (env.NODE_ENV === 'development' && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin))
        ) {
          callback(null, true);
          return;
        }
        callback(new Error('Origin not allowed by CORS'));
      },
      credentials: true,
    }),
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: env.NODE_ENV === 'test' ? 1000 : 60,
    standardHeaders: true,
    legacyHeaders: false,
  });

  app.use('/api/v1/health', healthRouter);
  app.use('/api/v1/auth', authLimiter, authRouter);
  app.use('/api/v1/customer/auth', authLimiter, customerAuthRouter);
  app.use('/api/v1/public', publicTenantRouter);
  app.use('/api/v1/public', publicQrRouter);
  app.use('/api/v1/public', publicMenuRouter);
  app.use('/api/v1/restaurant', restaurantRouter);
  app.use('/api/v1/onboarding', onboardingRouter);
  app.use('/api/v1/branches', branchesRouter);
  app.use('/api/v1/domains', domainsRouter);
  app.use('/api/v1/tables', tablesRouter);
  app.use('/api/v1/menu', menuRouter);
  app.use('/api/v1/cart', cartRouter);
  app.use('/api/v1/sessions', sessionsRouter);
  app.use('/api/v1/orders', ordersRouter);
  app.use('/api/v1/kds', kdsRouter);
  app.use('/api/v1/bills', billingRouter);
  app.use('/api/v1/payments', paymentsRouter);
  app.use('/api/v1/feedback', feedbackRouter);
  app.use('/api/v1/analytics', analyticsRouter);
  app.use('/api/v1/subscriptions', subscriptionsRouter);
  app.use('/api/v1/staff', staffRouter);
  app.use('/api/v1/admin', adminRouter);

  // Serve the built frontend same-origin when present (Render single-service
  // deploy). On Netlify the static site is served separately and this folder
  // does not exist inside the function bundle, so this is a no-op there.
  const webDist = path.resolve(__dirname, '../../web/dist');
  if (fs.existsSync(path.join(webDist, 'index.html'))) {
    app.use(express.static(webDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(webDist, 'index.html'));
    });
  }

  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: 'Endpoint not found',
      },
    });
  });

  app.use(errorHandler);

  return app;
}
