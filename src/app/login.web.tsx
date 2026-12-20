import { Redirect } from 'expo-router';
import { useState } from 'react';

import { Brand } from '@/admin/Brand';
import { useAuth } from '@/lib/auth';

function Frames() {
  return (
    <svg viewBox="0 0 620 370" className="te-frames" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="glass" x1="0" y1="0" x2=".7" y2="1">
          <stop stopColor="#aaf9ff" stopOpacity=".4" />
          <stop offset=".52" stopColor="#5bcfe7" stopOpacity=".06" />
          <stop offset="1" stopColor="#7afbff" stopOpacity=".22" />
        </linearGradient>
        <linearGradient id="rim">
          <stop stopColor="#56dfd0" />
          <stop offset=".52" stopColor="#e4fffe" />
          <stop offset="1" stopColor="#63d8fc" />
        </linearGradient>
        <path
          id="lens"
          d="M-104 -46 Q-102 -70 -72 -72 Q0 -80 73 -68 Q103 -63 99 -37 L90 12 Q81 69 36 74 Q-9 80 -54 70 Q-93 61 -100 5 Z"
        />
        <g id="optic">
          <use href="#lens" fill="url(#glass)" stroke="url(#rim)" strokeWidth="5" />
          <use href="#lens" transform="scale(.93 .91)" stroke="#c1ffff" opacity=".65" />
          <path d="M-68 20l58-66M-55 25l29-33" stroke="white" strokeWidth="2" opacity=".28" />
          <path d="M-9 0H9M0 -9V9" stroke="#8cf5ef" />
        </g>
      </defs>
      <g transform="translate(310 205) rotate(-11)">
        <g stroke="#bffbff" strokeWidth="1" opacity=".32">
          <path
            d="M-300 0H300M-290 -76H290M-290 76H290M-125 -157V129M125 -126V149M0 -135V141"
            strokeDasharray="5 6"
          />
          <circle cx="-125" r="102" />
          <circle cx="125" r="102" />
          <path d="M-230 98v18m210-18v18m-210-9h210m40 0h210m-210-9v18m210-18v18" />
        </g>
        <g stroke="url(#rim)" strokeWidth="4" strokeLinejoin="round" opacity=".7">
          <path d="M-230 -42L46 -114Q88 -125 116 -98L146 -67M230 -42L-46 -114Q-88 -125 -116 -98L-146 -67" />
        </g>
        <use href="#optic" x="-125" />
        <use href="#optic" transform="translate(125 0) scale(-1 1)" />
        <path
          d="M-25 -35Q0 -54 25 -35M-29 -12Q0 -36 29 -12M-242 -44h13m458 0h13"
          stroke="url(#rim)"
          strokeWidth="6"
          strokeLinecap="round"
        />
      </g>
    </svg>
  );
}

export default function Login() {
  const { session, signIn, loading } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [visible, setVisible] = useState(false);
  if (session) return <Redirect href="/admin" />;
  return (
    <main className="te te-login">
      <section className="te-cover">
        <Brand />
        <Frames />
        <div>
          <span className="te-kicker">Management portal</span>
          <h2>Service operations</h2>
        </div>
      </section>
      <section className="te-access">
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy || loading) return;
            const data = new FormData(event.currentTarget);
            setBusy(true);
            setError('');
            try {
              setError((await signIn(String(data.get('email')).trim(), String(data.get('password')))) ?? '');
            } catch {
              setError('Unable to connect. Check your connection and try again.');
            } finally {
              setBusy(false);
            }
          }}
        >
          <h1>Welcome back</h1>
          <p>Sign in to manage your service jobs.</p>
          <label htmlFor="email">Email address</label>
          <input
            id="email"
            name="email"
            type="email"
            placeholder="you@company.com"
            autoComplete="username"
            required
          />
          <label htmlFor="password">Password</label>
          <div className="te-password">
            <input
              id="password"
              name="password"
              type={visible ? 'text' : 'password'}
              placeholder="Enter your password"
              autoComplete="current-password"
              required
            />
            <button
              type="button"
              onClick={() => setVisible(!visible)}
              aria-label={visible ? 'Hide password' : 'Show password'}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                aria-hidden="true"
              >
                <path d="M2 12Q12 -3 22 12Q12 27 2 12Z" />
                <circle cx="12" cy="12" r="3.2" />
                {visible && <path d="M3 3l18 18" />}
              </svg>
            </button>
          </div>
          {error && (
            <div className="te-error" role="alert">
              {error}
            </div>
          )}
          <button className="te-action" disabled={busy || loading}>
            {busy ? 'Signing in…' : 'Sign in'} <span aria-hidden="true">→</span>
          </button>
        </form>
      </section>
    </main>
  );
}
