import React, { useState, useEffect } from 'react';
import { MIN_PASSWORD_LENGTH, pwnedCount } from '../services/passwordCheck';
import { authService } from '../services/authService';
import { useTranslation } from '../App';

interface AuthProps {
  onSuccess?: () => void;
  initialIsSignUp?: boolean;
}

const Auth: React.FC<AuthProps> = ({ onSuccess, initialIsSignUp = false }) => {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [isSignUp, setIsSignUp] = useState(initialIsSignUp);

  useEffect(() => {
    setIsSignUp(initialIsSignUp);
  }, [initialIsSignUp]);
  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  // "Forgot password": only the e-mail address, then a reset mail
  const [forgot, setForgot] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.includes('@')) {
      setError(t('auth_error_invalid_email'));
      return;
    }
    setLoading(true);
    try {
      await authService.requestPasswordReset(email);
      setResetSent(true);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('auth_error_generic'));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    setError(null);
    setLoading(true);
    try {
      // On success the browser leaves for Google, so loading stays on
      await authService.signInWithGoogle(isSignUp ? inviteCode.trim() || undefined : undefined);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('auth_error_generic'));
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    // Basic validation
    if (!email.includes('@')) {
      setError(t('auth_error_invalid_email' as any));
      setLoading(false);
      return;
    }
    // New accounts: at least MIN_PASSWORD_LENGTH characters (also set in Supabase Auth).
    // Signing in keeps working with older, shorter passwords.
    if (password.length < (isSignUp ? MIN_PASSWORD_LENGTH : 6)) {
      setError(t('auth_error_password_short' as any).replace('{n}', String(isSignUp ? MIN_PASSWORD_LENGTH : 6)));
      setLoading(false);
      return;
    }

    try {
      if (isSignUp) {
        // Refuse passwords known from data breaches (only a hash prefix leaves the browser)
        const breached = await pwnedCount(password);
        if (breached && breached > 0) {
          setError(t('auth_error_password_pwned').replace('{n}', breached.toLocaleString()));
          return;
        }
        await authService.signUp(email, password, inviteCode.trim() || undefined);
        alert(t('auth_signup_confirm' as any));
      } else {
        await authService.signIn(email, password);
        if (inviteCode.trim()) {
           localStorage.setItem('pending_invite_code', inviteCode.trim());
        }
        if (onSuccess) onSuccess();
      }
    } catch (err: any) {
      setError(err.message || t('auth_error_generic' as any));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto mt-20 p-8 bg-white rounded-3xl border border-stone-200 shadow-xl animate-in fade-in zoom-in-95 duration-500">
      <div className="text-center mb-8">
        <div className="bg-amber-500 w-16 h-16 rounded-2xl flex items-center justify-center text-white mx-auto mb-4 shadow-lg">
          <i className="fas fa-beer-mug-empty text-3xl"></i>
        </div>
        <h2 className="text-3xl font-black text-stone-900 uppercase italic">brewbindr</h2>
        <p className="text-stone-400 font-bold text-xs uppercase tracking-widest mt-1">
          {forgot ? t('auth_forgot_title') : isSignUp ? t('auth_signup_title' as any) : t('auth_signin_title' as any)}
        </p>
      </div>

      {forgot ? (
        <div className="space-y-4">
          {resetSent ? (
            <p role="status" className="p-4 bg-green-50 border border-green-100 rounded-xl text-green-800 text-sm font-medium">{t('auth_forgot_sent')}</p>
          ) : (
            <form onSubmit={handleForgot} className="space-y-4">
              <p className="text-sm text-stone-500">{t('auth_forgot_hint')}</p>
              <div>
                <label htmlFor="auth-forgot-email" className="block text-[10px] font-black text-stone-400 uppercase mb-1 ml-1">{t('auth_email_label' as any)}</label>
                <input
                  id="auth-forgot-email"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  className="w-full px-4 py-3 bg-stone-50 border border-stone-200 rounded-xl font-medium focus:ring-2 focus:ring-amber-500/20 outline-none transition-all"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  maxLength={255}
                />
              </div>
              {error && <p role="alert" className="p-3 bg-red-50 border border-red-100 rounded-xl text-red-600 text-xs font-bold">{error}</p>}
              <button type="submit" disabled={loading} className="w-full py-4 bg-stone-900 text-white rounded-2xl font-black text-sm uppercase tracking-widest hover:bg-black transition-all shadow-lg disabled:opacity-50">
                {loading ? <i className="fas fa-circle-notch fa-spin" aria-hidden="true"></i> : t('auth_forgot_btn')}
              </button>
            </form>
          )}
          <div className="pt-6 border-t border-stone-100 text-center">
            <button type="button" onClick={() => { setForgot(false); setResetSent(false); setError(null); }} className="text-stone-400 hover:text-amber-600 font-bold text-xs uppercase tracking-widest transition-colors">
              {t('auth_back_to_signin')}
            </button>
          </div>
        </div>
      ) : (<>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="auth-email" className="block text-[10px] font-black text-stone-400 uppercase mb-1 ml-1">{t('auth_email_label' as any)}</label>
          <input
            id="auth-email"
            name="email"
            type="email"
            required
            className="w-full px-4 py-3 bg-stone-50 border border-stone-200 rounded-xl font-medium focus:ring-2 focus:ring-amber-500/20 outline-none transition-all"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="brewmaster@example.com"
            maxLength={255}
          />
        </div>
        <div>
          <label htmlFor="auth-password" className="block text-[10px] font-black text-stone-400 uppercase mb-1 ml-1">{t('auth_password_label' as any)}</label>
          <input
            id="auth-password"
            name="password"
            type="password"
            required
            className="w-full px-4 py-3 bg-stone-50 border border-stone-200 rounded-xl font-medium focus:ring-2 focus:ring-amber-500/20 outline-none transition-all"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            minLength={isSignUp ? MIN_PASSWORD_LENGTH : undefined}
            maxLength={100}
            autoComplete={isSignUp ? 'new-password' : 'current-password'}
            aria-describedby={isSignUp ? 'auth-password-hint' : undefined}
          />
          {isSignUp && (
            <p id="auth-password-hint" className="text-[9px] text-stone-400 mt-1 ml-1 font-bold italic">
              {t('auth_password_hint').replace('{n}', String(MIN_PASSWORD_LENGTH))}
            </p>
          )}
        </div>

        {isSignUp && (
          <div>
            <label htmlFor="auth-invite-code" className="block text-[10px] font-black text-stone-400 uppercase mb-1 ml-1">{t('auth_invite_code_label' as any)}</label>
            <input
              id="auth-invite-code"
              name="invite_code"
              type="text"
              className="w-full px-4 py-3 bg-stone-50 border border-stone-200 rounded-xl font-medium focus:ring-2 focus:ring-amber-500/20 outline-none transition-all uppercase placeholder:normal-case"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
              placeholder="ABCDEF"
              maxLength={20}
            />
            <p className="text-[9px] text-stone-400 mt-1 ml-1 font-bold italic">{t('auth_invite_code_hint' as any)}</p>
          </div>
        )}

        {error && (
          <div className="p-3 bg-red-50 border border-red-100 rounded-xl text-red-600 text-xs font-bold flex items-center gap-2 animate-in slide-in-from-top-2">
            <i className="fas fa-exclamation-circle"></i>
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full py-4 bg-stone-900 text-white rounded-2xl font-black text-sm uppercase tracking-widest hover:bg-black transition-all shadow-lg disabled:opacity-50 mt-2"
        >
          {loading ? (
            <i className="fas fa-circle-notch fa-spin"></i>
          ) : (
            isSignUp ? t('auth_signup_btn' as any) : t('auth_signin_btn' as any)
          )}
        </button>
        {!isSignUp && (
          <div className="text-center">
            <button type="button" onClick={() => { setForgot(true); setError(null); }} className="text-stone-400 hover:text-amber-600 font-bold text-[11px] transition-colors">
              {t('auth_forgot_link')}
            </button>
          </div>
        )}
      </form>

      <div className="flex items-center gap-3 my-6" aria-hidden="true">
        <div className="flex-1 border-t border-stone-100"></div>
        <span className="text-[10px] font-black text-stone-300 uppercase tracking-widest">{t('auth_or')}</span>
        <div className="flex-1 border-t border-stone-100"></div>
      </div>
      <button
        type="button"
        onClick={handleGoogle}
        disabled={loading}
        className="w-full py-3 bg-white border border-stone-200 text-stone-700 rounded-2xl font-bold text-sm hover:bg-stone-50 transition-all disabled:opacity-50 flex items-center justify-center gap-3"
      >
        {/* Google's standard "G" logo, as its sign-in branding guidelines ask */}
        <svg className="w-[18px] h-[18px]" viewBox="0 0 48 48" aria-hidden="true">
          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
          <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
        </svg>
        {t('auth_google_btn')}
      </button>
      {isSignUp && (
        <p className="text-[9px] text-stone-400 mt-2 text-center font-bold italic">{t('auth_google_invite_hint')}</p>
      )}

      <div className="mt-8 pt-6 border-t border-stone-100 text-center">
        <button
          onClick={() => setIsSignUp(!isSignUp)}
          className="text-stone-400 hover:text-amber-600 font-bold text-xs uppercase tracking-widest transition-colors"
        >
          {isSignUp ? t('auth_switch_to_signin' as any) : t('auth_switch_to_signup' as any)}
        </button>
      </div>
      </>)}
    </div>
  );
};

export default Auth;
