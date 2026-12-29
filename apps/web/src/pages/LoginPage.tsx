import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Building2, Lock } from 'lucide-react';
import { apiFetch, ApiError } from '../lib/api';
import { useAuthStore, type ActiveRestaurant, type AuthUser } from '../stores/authStore';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Card } from '../components/ui/Card';
import { GoogleSignInButton, GOOGLE_CLIENT_ID } from '../components/GoogleSignInButton';

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

type LoginForm = z.infer<typeof loginSchema>;

export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);
  const [serverError, setServerError] = useState<string | null>(null);
  const [googleBusy, setGoogleBusy] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
  });

  const completeSignIn = async (accessToken: string) => {
    useAuthStore.getState().setAccessToken(accessToken);
    const me = await apiFetch<{
      user: AuthUser;
      activeRestaurant: ActiveRestaurant | null;
    }>('/api/v1/auth/me');

    setSession({
      accessToken,
      user: me.user,
      activeRestaurant: me.activeRestaurant,
    });

    if (me.user.isSuperAdmin && !me.activeRestaurant) {
      navigate('/admin');
    } else {
      navigate('/dashboard');
    }
  };

  const onSubmit = async (values: LoginForm) => {
    setServerError(null);
    try {
      const loginData = await apiFetch<{
        accessToken: string;
        user: AuthUser;
      }>('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify(values),
      });

      await completeSignIn(loginData.accessToken);
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : 'Unable to sign in');
    }
  };

  const onGoogleCredential = async (credential: string) => {
    setServerError(null);
    setGoogleBusy(true);
    try {
      const loginData = await apiFetch<{
        accessToken: string;
        user: AuthUser;
      }>('/api/v1/auth/google', {
        method: 'POST',
        body: JSON.stringify({ credential }),
      });

      await completeSignIn(loginData.accessToken);
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : 'Unable to sign in with Google');
    } finally {
      setGoogleBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-white">
            <Building2 className="h-5 w-5" />
          </div>
          <h1 className="mt-4 text-xl font-semibold tracking-tight text-slate-900">
            Sign in to RestaurantOS
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Multi-tenant restaurant operations & white-label console
          </p>
        </div>

        <Card className="p-6">
          {serverError && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {serverError}
            </div>
          )}

          {GOOGLE_CLIENT_ID && (
            <>
              <GoogleSignInButton
                text="signin_with"
                onCredential={onGoogleCredential}
                onError={setServerError}
              />
              {googleBusy && (
                <p className="mt-2 text-center text-xs text-slate-500">Verifying with Google…</p>
              )}
              <div className="my-4 flex items-center gap-3">
                <div className="h-px flex-1 bg-slate-200" />
                <span className="text-[11px] uppercase tracking-wide text-slate-400">
                  or staff / admin email
                </span>
                <div className="h-px flex-1 bg-slate-200" />
              </div>
            </>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <Input
              label="Work Email"
              type="email"
              placeholder="owner@grandkitchen.com"
              error={errors.email?.message}
              {...register('email')}
            />

            <Input
              label="Password"
              type="password"
              placeholder="••••••••"
              error={errors.password?.message}
              {...register('password')}
            />

            <Button type="submit" className="w-full" loading={isSubmitting}>
              <Lock className="h-4 w-4" />
              Sign In
            </Button>
          </form>
        </Card>

        <p className="text-center text-xs text-slate-500">
          New restaurant on RestaurantOS?{' '}
          <Link to="/register" className="font-medium text-slate-900 hover:underline">
            Create your tenant workspace
          </Link>
        </p>
      </div>
    </div>
  );
};
