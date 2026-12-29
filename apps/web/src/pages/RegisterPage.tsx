import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Building2, ArrowRight, ShieldCheck } from 'lucide-react';
import { apiFetch, ApiError } from '../lib/api';
import { useAuthStore, type ActiveRestaurant, type AuthUser } from '../stores/authStore';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Card } from '../components/ui/Card';
import {
  GoogleSignInButton,
  GOOGLE_CLIENT_ID,
  decodeGoogleProfile,
} from '../components/GoogleSignInButton';

const restaurantFields = {
  phone: z.string().min(8, 'Phone number is required').optional().or(z.literal('')),
  restaurantName: z.string().min(2, 'Restaurant name is required'),
  restaurantSlug: z
    .string()
    .regex(/^[a-z0-9-]*$/, 'Lowercase letters, numbers, and hyphens only')
    .optional(),
};

const googleRegisterSchema = z.object({
  fullName: z.string().min(2, 'Full name is required'),
  ...restaurantFields,
});

const legacyRegisterSchema = z.object({
  fullName: z.string().min(2, 'Full name is required'),
  email: z.string().email('Valid email is required'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  ...restaurantFields,
});

type GoogleRegisterForm = z.infer<typeof googleRegisterSchema>;
type LegacyRegisterForm = z.infer<typeof legacyRegisterSchema>;

async function completeRegistration(accessToken: string, navigate: (path: string) => void) {
  useAuthStore.getState().setAccessToken(accessToken);
  const me = await apiFetch<{
    user: AuthUser;
    activeRestaurant: ActiveRestaurant | null;
  }>('/api/v1/auth/me');

  useAuthStore.getState().setSession({
    accessToken,
    user: me.user,
    activeRestaurant: me.activeRestaurant,
  });

  navigate('/dashboard');
}

const GoogleRegisterFormView: React.FC = () => {
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);
  const [credential, setCredential] = useState<string | null>(null);
  const [googleEmail, setGoogleEmail] = useState('');

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<GoogleRegisterForm>({
    resolver: zodResolver(googleRegisterSchema),
  });

  const onGoogleCredential = (cred: string) => {
    const profile = decodeGoogleProfile(cred);
    setCredential(cred);
    setGoogleEmail(profile.email);
    if (profile.name) setValue('fullName', profile.name);
    setServerError(null);
  };

  const onSubmit = async (values: GoogleRegisterForm) => {
    if (!credential) {
      setServerError('Continue with Google first so we can verify your email.');
      return;
    }
    setServerError(null);
    try {
      const res = await apiFetch<{ accessToken: string; user: AuthUser }>(
        '/api/v1/auth/google/register',
        {
          method: 'POST',
          body: JSON.stringify({
            credential,
            fullName: values.fullName,
            phone: values.phone || undefined,
            restaurantName: values.restaurantName,
            restaurantSlug: values.restaurantSlug || undefined,
          }),
        },
      );

      await completeRegistration(res.accessToken, navigate);
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : 'Registration failed');
    }
  };

  if (!credential) {
    return (
      <div className="space-y-4">
        {serverError && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {serverError}
          </div>
        )}
        <p className="text-center text-sm text-slate-500">
          We verify your email with Google, so fake emails can't create workspaces.
        </p>
        <GoogleSignInButton
          text="signup_with"
          onCredential={onGoogleCredential}
          onError={setServerError}
        />
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      {serverError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {serverError}
        </div>
      )}

      <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
        <ShieldCheck className="h-4 w-4 shrink-0" />
        <span>
          Verified with Google{googleEmail ? `: ${googleEmail}` : ''}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input
          label="Owner Full Name"
          placeholder="Arjun Mehta"
          error={errors.fullName?.message}
          {...register('fullName')}
        />
        <Input
          label="Phone Number"
          placeholder="+91 98765 43210"
          error={errors.phone?.message}
          {...register('phone')}
        />
      </div>

      <div className="border-t border-slate-100 pt-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Restaurant Name"
            placeholder="The Grand Kitchen"
            error={errors.restaurantName?.message}
            {...register('restaurantName')}
          />
          <Input
            label="Subdomain Slug (optional)"
            placeholder="the-grand-kitchen"
            error={errors.restaurantSlug?.message}
            {...register('restaurantSlug')}
          />
        </div>
      </div>

      <Button type="submit" className="w-full" loading={isSubmitting}>
        Create Workspace
        <ArrowRight className="h-4 w-4" />
      </Button>
    </form>
  );
};

const LegacyRegisterFormView: React.FC = () => {
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LegacyRegisterForm>({
    resolver: zodResolver(legacyRegisterSchema),
  });

  const onSubmit = async (values: LegacyRegisterForm) => {
    setServerError(null);
    try {
      const payload = {
        ...values,
        phone: values.phone || undefined,
        restaurantSlug: values.restaurantSlug || undefined,
      };
      const res = await apiFetch<{ accessToken: string; user: AuthUser }>(
        '/api/v1/auth/register',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );

      await completeRegistration(res.accessToken, navigate);
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : 'Registration failed');
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      {serverError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {serverError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input
          label="Owner Full Name"
          placeholder="Arjun Mehta"
          error={errors.fullName?.message}
          {...register('fullName')}
        />
        <Input
          label="Phone Number"
          placeholder="+91 98765 43210"
          error={errors.phone?.message}
          {...register('phone')}
        />
      </div>

      <Input
        label="Work Email"
        type="email"
        placeholder="arjun@grandkitchen.com"
        error={errors.email?.message}
        {...register('email')}
      />

      <Input
        label="Password"
        type="password"
        placeholder="Minimum 8 characters"
        error={errors.password?.message}
        {...register('password')}
      />

      <div className="border-t border-slate-100 pt-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Restaurant Name"
            placeholder="The Grand Kitchen"
            error={errors.restaurantName?.message}
            {...register('restaurantName')}
          />
          <Input
            label="Subdomain Slug (optional)"
            placeholder="the-grand-kitchen"
            error={errors.restaurantSlug?.message}
            {...register('restaurantSlug')}
          />
        </div>
      </div>

      <Button type="submit" className="w-full" loading={isSubmitting}>
        Create Workspace
        <ArrowRight className="h-4 w-4" />
      </Button>
    </form>
  );
};

export const RegisterPage: React.FC = () => {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-lg space-y-6">
        <div className="text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-white">
            <Building2 className="h-5 w-5" />
          </div>
          <h1 className="mt-4 text-xl font-semibold tracking-tight text-slate-900">
            Create your RestaurantOS workspace
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Isolated multi-tenant SaaS environment with white-label storefront
          </p>
        </div>

        <Card className="p-6">
          {GOOGLE_CLIENT_ID ? <GoogleRegisterFormView /> : <LegacyRegisterFormView />}
        </Card>

        <p className="text-center text-xs text-slate-500">
          Already registered?{' '}
          <Link to="/login" className="font-medium text-slate-900 hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
};
