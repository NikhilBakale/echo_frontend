import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Loader2, LogIn } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const echoLetters = ['E', 'C', 'H', 'O'];

export const LoginPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [lettersVisible, setLettersVisible] = useState<boolean[]>([false, false, false, false]);
  const [postLogin, setPostLogin] = useState(false);
  const { signIn } = useAuth();
  const navigate = useNavigate();

  // Color the scrollbar gutter dark so it matches the login background
  useEffect(() => {
    const prevBodyBg = document.body.style.backgroundColor;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;

    document.body.style.backgroundColor = '#0d1117';
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    return () => {
      document.body.style.backgroundColor = prevBodyBg;
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    };
  }, []);

  useEffect(() => {
    if (imageLoaded) {
      // Stagger each letter of ECHO
      echoLetters.forEach((_, i) => {
        setTimeout(() => {
          setLettersVisible(prev => {
            const next = [...prev];
            next[i] = true;
            return next;
          });
        }, 900 + i * 400);
      });
    }
  }, [imageLoaded]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await signIn(email, password);
      // Slide card out, then navigate quickly so dashboard loads in background
      setPostLogin(true);
      setTimeout(() => navigate('/', { state: { justLoggedIn: true } }), 350);
    } catch (error: any) {
      console.error('Login error:', error);
      if (error.code === 'auth/user-not-found' || error.code === 'auth/wrong-password' || error.code === 'auth/invalid-credential') {
        setError('Invalid email or password');
      } else if (error.code === 'auth/invalid-email') {
        setError('Invalid email format');
      } else if (error.code === 'auth/too-many-requests') {
        setError('Too many failed attempts. Please try again later');
      } else if (error.message === 'User data not found in database') {
        setError('User account not properly configured. Contact admin');
      } else {
        setError('Failed to sign in. Please try again');
      }
      setLoading(false);
    }
  };

  return (
    <>
      {/* Preload image — page is hidden until it resolves */}
      <img
        src="/login.svg"
        alt=""
        className="hidden"
        onLoad={() => setImageLoaded(true)}
        onError={() => setImageLoaded(true)} // still show page if image fails
      />

      <style>{`
        @keyframes letterSlide {
          0%   { opacity: 0; transform: translateX(-40px); filter: blur(6px); }
          60%  { opacity: 1; transform: translateX(4px); filter: blur(0); }
          80%  { transform: translateX(-2px); }
          100% { opacity: 1; transform: translateX(0); }
        }
        @keyframes glowPulse {
          0%, 100% { text-shadow: 0 0 20px rgba(255,255,255,0.4), 0 0 40px rgba(255,255,255,0.2); }
          50%       { text-shadow: 0 0 40px rgba(255,255,255,0.8), 0 0 80px rgba(255,255,255,0.4), 0 0 120px rgba(200,220,255,0.3); }
        }
        @keyframes fadeSlideUp {
          from { opacity: 0; transform: translateY(20px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @keyframes subtleFadeIn {
          from { opacity: 0; }
          to   { opacity: 1; }
        }
        .echo-letter {
          display: inline-block;
          opacity: 0;
          transition: none;
        }
        .echo-letter.visible {
          animation: letterSlide 1.1s cubic-bezier(0.22, 1, 0.36, 1) forwards,
                     glowPulse 3s ease-in-out infinite 2s;
        }
        .welcome-text {
          opacity: 0;
          animation: fadeSlideUp 0.8s ease forwards 0.1s;
        }
        .byline-text {
          opacity: 0;
          animation: fadeSlideUp 0.8s ease forwards 1.2s;
        }
        .card-animate {
          opacity: 0;
          animation: fadeSlideUp 0.9s ease forwards 1.4s;
        }
        @keyframes slideOutRight {
          0%   { opacity: 1; transform: translateX(0) scale(1); filter: blur(0); }
          100% { opacity: 0; transform: translateX(110vw) scale(0.95); filter: blur(3px); }
        }
        @keyframes welcomeFromLeft {
          0%   { opacity: 0; transform: translateX(-80px); filter: blur(4px); }
          60%  { opacity: 1; transform: translateX(5px); filter: blur(0); }
          80%  { transform: translateX(-2px); }
          100% { opacity: 1; transform: translateX(0); }
        }
        .post-login-out {
          animation: slideOutRight 0.7s cubic-bezier(0.4, 0, 1, 1) forwards;
        }
        .welcome-from-left {
          animation: welcomeFromLeft 1.8s cubic-bezier(0.22, 1, 0.36, 1) 0.3s forwards;
        }
      `}</style>

      <div
        className="flex flex-col items-center justify-center overflow-hidden"
        style={{
          position: 'fixed',
          inset: 0,
          width: '100vw',
          height: '100dvh',
          backgroundImage: 'url(/login.svg)',
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          backgroundRepeat: 'no-repeat',
          backgroundColor: '#0d1117',
        }}
      >
        {/* Dark overlay for readability */}
        <div className="absolute inset-0 bg-black/40" />

        {/* Content — slides out right after successful login */}
        <div className={`relative z-10 flex flex-col items-center w-full max-w-sm px-4${postLogin ? ' post-login-out' : ''}`}>

          {/* Top text block */}
          <div className="text-center mb-8 select-none">

            {/* ECHO animated title */}
            <div className="flex items-center justify-center gap-1 mb-2" aria-label="ECHO">
              {echoLetters.map((letter, i) => (
                <span
                  key={i}
                  className={`echo-letter${lettersVisible[i] ? ' visible' : ''}`}
                  style={{
                    fontSize: 'clamp(2.5rem, 8vw, 4rem)',
                    fontWeight: 900,
                    color: '#ffffff',
                    letterSpacing: '0.08em',
                    lineHeight: 1,
                    fontFamily: "'Segoe UI', system-ui, sans-serif",
                  }}
                >
                  {letter}
                </span>
              ))}
            </div>

            <p className="byline-text text-white/60 text-sm tracking-[0.3em] uppercase">
              by wildsynapse
            </p>
          </div>

          {/* Login card — 70% transparent glassmorphism */}
          <div
            className="card-animate w-full rounded-2xl p-7 shadow-2xl"
            style={{
              background: 'rgba(255, 255, 255, 0.07)',
              backdropFilter: 'blur(20px)',
              WebkitBackdropFilter: 'blur(20px)',
              border: '1px solid rgba(255,255,255,0.18)',
            }}
          >
            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Error */}
              {error && (
                <div className="flex items-start gap-2 bg-red-500/20 border border-red-400/40 rounded-lg px-4 py-3">
                  <AlertCircle className="w-4 h-4 text-red-300 flex-shrink-0 mt-0.5" />
                  <p className="text-sm text-red-200">{error}</p>
                </div>
              )}

              {/* Email */}
              <div>
                <label className="block text-xs font-medium text-white/70 mb-1.5 tracking-wide uppercase">
                  Email
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-lg text-white placeholder-white/40 text-sm outline-none focus:ring-2 focus:ring-white/40 transition-all"
                  style={{ background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.2)' }}
                  placeholder="you@example.com"
                  required
                  disabled={loading}
                  autoComplete="email"
                />
              </div>

              {/* Password */}
              <div>
                <label className="block text-xs font-medium text-white/70 mb-1.5 tracking-wide uppercase">
                  Password
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-lg text-white placeholder-white/40 text-sm outline-none focus:ring-2 focus:ring-white/40 transition-all"
                  style={{ background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.2)' }}
                  placeholder="••••••••"
                  required
                  disabled={loading}
                  autoComplete="current-password"
                />
              </div>

              {/* Submit */}
              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg font-semibold text-sm tracking-wide transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                style={{
                  background: 'rgba(255,255,255,0.9)',
                  color: '#1e293b',
                }}
                onMouseEnter={e => { if (!loading) (e.currentTarget as HTMLButtonElement).style.background = 'rgba(255,255,255,1)'; }}
                onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = 'rgba(255,255,255,0.9)'; }}
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Signing in…
                  </>
                ) : (
                  <>
                    <LogIn className="w-4 h-4" />
                    Sign In
                  </>
                )}
              </button>
            </form>

            <p className="text-center text-white/35 text-xs mt-5">
              Contact your administrator for access
            </p>
          </div>
        </div>
      </div>
    </>
  );
};
