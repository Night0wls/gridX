
import { useState } from 'react';
import type { FormEvent } from 'react';
import { login } from '../../services/authService';
import type { AuthSession } from '../../services/authService';
import type { UserRole } from '../../types';

interface LoginPageProps {
  onLogin: (session: AuthSession) => void;
}

export function LoginPage({ onLogin }: LoginPageProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('AREA_ENGINEER');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSubmitting) return;

    setError('');
    setIsSubmitting(true);

    try {
      const session = await login(email, password, role);
      onLogin(session);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to sign in. Please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  const inputStyle =
    'w-full rounded-xl border border-[#DFE6F1] bg-[#F8FAFD] ' +
    'px-3.5 py-2.5 text-sm text-[#17243C] placeholder:text-[#8494AD] ' +
    'outline-none transition focus:border-[#1155CC] ' +
    'focus:ring-2 focus:ring-[#1155CC]/15 ' +
    'disabled:cursor-not-allowed disabled:opacity-60';

  return (
    <main className="min-h-screen w-full bg-[#F3F7FF] text-[#17243C] lg:h-screen lg:overflow-hidden">
      <div className="grid min-h-screen w-full grid-cols-1 lg:h-screen lg:grid-cols-[minmax(380px,42%)_1fr]">

        {/* Left login panel */}
        <section
          aria-labelledby="login-heading"
          className="relative flex min-h-screen flex-col justify-center px-6 py-6 sm:px-10 lg:h-screen lg:min-h-0 lg:overflow-y-auto lg:px-12"
          style={{
            backgroundImage:
              'radial-gradient(#DCE8FC 1.2px, transparent 1.2px)',
            backgroundSize: '14px 14px'
          }}
        >
          <div className="mx-auto w-full max-w-[390px]">

            {/* New GridX branding */}
            <div className="mb-5 flex items-center gap-3">
              <img
                src="/gridx-logo-high-quality.jpg"
                alt="GridX Logo"
                className="h-12 w-12 shrink-0 rounded-xl object-contain shadow-sm"
              />

              <div className="text-[26px] font-extrabold tracking-tight">
                <span className="text-[#17243C]">Grid</span>
                <span className="text-[#1155CC]">X</span>
              </div>
            </div>

            <h1
              id="login-heading"
              className="mb-4 text-[26px] font-bold tracking-tight text-[#14213B] sm:text-[30px]"
            >
              Welcome Back <span aria-hidden="true">👋</span>
            </h1>

            <form
              onSubmit={handleSubmit}
              aria-busy={isSubmitting}
              className="space-y-3.5"
            >
              {/* Email */}
              <div>
                <label
                  htmlFor="login-email"
                  className="mb-2 block text-sm font-semibold"
                >
                  Email
                </label>

                <input
                  id="login-email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  placeholder="Example@email.com"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  disabled={isSubmitting}
                  required
                  className={inputStyle}
                />
              </div>

              {/* Password */}
              <div>
                <label
                  htmlFor="login-password"
                  className="mb-2 block text-sm font-semibold"
                >
                  Password
                </label>

                <div className="relative">
                  <input
                    id="login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="At least 8 characters"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    disabled={isSubmitting}
                    required
                    className={`${inputStyle} pr-20`}
                  />

                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    disabled={isSubmitting}
                    aria-label={
                      showPassword ? 'Hide password' : 'Show password'
                    }
                    aria-controls="login-password"
                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-xs font-semibold text-[#1155CC] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1155CC]"
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>

              {/* Role selector */}
              <div>
                <label
                  htmlFor="login-role"
                  className="mb-2 block text-sm font-semibold"
                >
                  Prototype role
                </label>

                <select
                  id="login-role"
                  value={role}
                  onChange={(event) =>
                    setRole(event.target.value as UserRole)
                  }
                  disabled={isSubmitting}
                  className={inputStyle}
                >
                  <option value="SUPER_ADMIN">Super Admin</option>
                  <option value="AREA_ENGINEER">Area Engineer</option>
                  <option value="FIELD_SURVEYOR">Field Surveyor</option>
                </select>

                <p className="mt-2 text-xs text-[#7385A1]">
                  Choose a role to preview its available screens
                  and permissions.
                </p>
              </div>

              {/* Forgot Password preview */}
              <div className="flex justify-end">
                <span className="text-sm font-semibold text-[#1155CC]">
                  Forgot Password?
                </span>
              </div>

              {/* Error message */}
              {error && (
                <p
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
                >
                  {error}
                </p>
              )}

              {/* Login button */}
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full rounded-xl bg-[#1155CC] px-4 py-2.5 text-base font-semibold text-white shadow-sm transition hover:bg-[#0D47B2] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1155CC] disabled:cursor-wait disabled:opacity-60"
              >
                {isSubmitting ? 'Logging in…' : 'Log in'}
              </button>
            </form>

            {/* Separator */}
            <div className="my-4 flex items-center gap-4">
              <div className="h-px flex-1 bg-[#DCE4F0]" />
              <span className="text-sm font-medium text-[#17243C]">
                Or
              </span>
              <div className="h-px flex-1 bg-[#DCE4F0]" />
            </div>

            {/* Google sign-in preview */}
            <div className="flex w-full items-center justify-center gap-3 rounded-xl border border-[#DFE6F1] bg-white px-4 py-2.5 text-sm font-semibold text-[#263653]">
              <span className="text-xl font-bold text-[#4285F4]">
                G
              </span>
              Sign in with Google
            </div>

            {/* Sign-up preview */}
            <p className="mt-4 text-center text-sm font-semibold text-[#17243C]">
              Don't have an account?{' '}
              <span className="text-[#1155CC]">Sign up</span>
            </p>

            {/* Prototype notice */}
            <p className="mt-3 text-center text-xs text-[#7385A1]">
              Development demo — use your assigned test account.
            </p>

            <p className="mt-4 text-center text-sm text-[#52647F]">
              © 2026 GridX
            </p>
          </div>
        </section>

        {/* Right visual panel */}
        <aside
          aria-label="GridX mapping illustration"
          className="hidden p-5 lg:block lg:h-screen"
        >
          <div className="relative h-full w-full overflow-hidden rounded-[24px] border border-[#DFE6F1] bg-[#E6EDF8]">
            <img
              src="/gridx-login-map.png"
              alt="Illustrative city planning map for GridX"
              className="h-full w-full object-cover"
            />

            <div className="pointer-events-none absolute inset-0 bg-[#1155CC]/[0.04]" />
          </div>
        </aside>

      </div>
    </main>
  );
}
