import { useState } from 'react';
import { useAuthStore } from '../store/useAuthStore';
import { t } from '../i18n';

/**
 * Shown after arriving from a recovery link.
 *
 * The link has already signed the user in, so the editor is technically
 * reachable - but handing it over before a new password is set would leave the
 * account still locked out next time. It stays here until the password is
 * changed, or the user signs out.
 *
 * On the reset-password page (`standalone`) the editor is not even mounted, so
 * finishing - or giving up - goes back to the site root.
 */
export function RecoveryScreen({ standalone = false }: { standalone?: boolean }) {
  const completeRecovery = useAuthStore((s) => s.completeRecovery);
  const signOut = useAuthStore((s) => s.signOut);
  const signingIn = useAuthStore((s) => s.signingIn);
  const error = useAuthStore((s) => s.error);

  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [done, setDone] = useState(false);

  const mismatch = repeat.length > 0 && password !== repeat;
  const canSave = password.length >= 12 && password === repeat && !signingIn && !done;

  if (done) {
    return (
      <div className="login-screen">
        <div className="login-card">
          <p className="login-sub">{t('recovery.done')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="login-screen">
      <form
        className="login-card"
        onSubmit={(e) => {
          e.preventDefault();
          if (!canSave) return;
          void completeRecovery(password).then((ok) => {
            if (!ok || !standalone) return;
            setDone(true);
            // The session is already stored, so the root opens straight into
            // the editor with the new password in force.
            window.location.replace('/');
          });
        }}
      >
        <h1>{t('recovery.title')}</h1>
        <p className="login-sub">{t('recovery.subtitle')}</p>

        <label className="field">
          <span>{t('recovery.newPassword')}</span>
          <input
            type="password"
            value={password}
            autoComplete="new-password"
            autoFocus
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <label className="field">
          <span>{t('recovery.repeat')}</span>
          <input
            type="password"
            value={repeat}
            autoComplete="new-password"
            onChange={(e) => setRepeat(e.target.value)}
          />
        </label>

        {error && (
          <p className="login-error" role="alert">
            {error}
          </p>
        )}

        <p className="login-hint">
          {mismatch ? t('recovery.mismatch') : t('recovery.minLength', { n: 12 })}
        </p>

        <button className="btn primary full" type="submit" disabled={!canSave}>
          {signingIn ? '…' : t('recovery.save')}
        </button>
        <button
          type="button"
          className="link-button"
          onClick={() =>
            void signOut().then(() => {
              if (standalone) window.location.replace('/');
            })
          }
        >
          {t('recovery.cancel')}
        </button>
      </form>
    </div>
  );
}

/**
 * The recovery link did not work: expired (an hour by default), already used,
 * or opened by a mail scanner before the person clicked it. Said plainly, with
 * the way to get a new one, instead of a login form that does not explain why
 * the link "did nothing".
 */
export function BadRecoveryLinkScreen() {
  return (
    <div className="login-screen">
      <div className="login-card">
        <h1>{t('recovery.badLinkTitle')}</h1>
        <p className="login-sub">{t('recovery.badLinkBody')}</p>
        <button className="btn primary full" onClick={() => window.location.replace('/?forgot')}>
          {t('recovery.requestNew')}
        </button>
        <button className="link-button" onClick={() => window.location.replace('/')}>
          {t('auth.backToSignInPage')}
        </button>
      </div>
    </div>
  );
}
