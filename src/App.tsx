import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router-dom';
import { MotionConfig, motion, useReducedMotion } from 'framer-motion';
import { Compass, Home } from 'lucide-react';
import { useAppStore } from './store/appStore';
import { Toaster } from './components/Toaster';
import { Logo } from './components/Logo';
import { StadiumBackground } from './components/StadiumBackground';
import { ErrorPanel, FullPageLoader } from './components/ui';
import Landing from './pages/Landing';

// Secondary screens are split into their own chunks so the stadium landing page
// and game-critical screens stay light on mobile connections.
const Rules = lazy(() => import('./pages/Rules'));
const CreateAuction = lazy(() => import('./pages/CreateAuction'));
const JoinAuction = lazy(() => import('./pages/JoinAuction'));
const Lobby = lazy(() => import('./pages/Lobby'));
const Auction = lazy(() => import('./pages/Auction'));
const Results = lazy(() => import('./pages/Results'));
const Tournament = lazy(() => import('./pages/Tournament'));
const MatchCentre = lazy(() => import('./pages/MatchCentre'));
const Stats = lazy(() => import('./pages/Stats'));

function BootScreen({ error, onRetry }: { error: string | null; onRetry: () => void }) {
  return (
    <div className="relative flex min-h-[100dvh] flex-col items-center justify-center overflow-hidden bg-ink-950 px-4">
      <StadiumBackground />
      <div className="relative z-10 flex w-full max-w-xl flex-col items-center text-center">
        <div className="scale-125 sm:scale-150">
          <Logo compact />
        </div>
        {error ? (
          <div className="mt-8 w-full text-left">
            <ErrorPanel
              title="The arena server is not answering"
              message={`${error} Start the local game server with "npm run dev", or check your Supabase configuration and connection, then try again.`}
              action={
                <button onClick={onRetry} className="btn btn-gold">
                  Try again
                </button>
              }
            />
          </div>
        ) : (
          <div className="mt-10 flex flex-col items-center gap-3">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-pitch-400/25 border-t-pitch-400" />
            <p className="text-sm text-slate-400">Opening the stadium…</p>
          </div>
        )}
      </div>
    </div>
  );
}

function PageFade({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={reduce ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduce ? undefined : { opacity: 0, y: -6 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
    >
      {children}
    </motion.div>
  );
}

function NotFound() {
  return (
    <div className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden px-4 py-16">
      <StadiumBackground />
      <div className="relative z-10 w-full max-w-lg text-center">
        <p className="eyebrow justify-center">Outside the boundary</p>
        <h1 className="display mt-3 text-6xl text-white sm:text-7xl">
          404 <span className="text-green-grad">WIDE</span>
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-slate-400">That page is not part of the arena. Head back to the pavilion and start from the landing page.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link to="/" className="btn btn-gold">
            <Home size={16} /> Back to home
          </Link>
          <Link to="/join" className="btn btn-ghost">
            <Compass size={16} /> Join a room
          </Link>
        </div>
      </div>
    </div>
  );
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  }, [pathname]);
  return null;
}

function AnimatedRoutes() {
  const location = useLocation();
  return (
    <Suspense
      fallback={
        <div className="min-h-[100dvh] bg-ink-950">
          <FullPageLoader title="Loading the arena…" />
        </div>
      }
    >
      <Routes location={location} key={location.pathname}>
        <Route path="/" element={<PageFade><Landing /></PageFade>} />
        <Route path="/rules" element={<PageFade><Rules /></PageFade>} />
        <Route path="/create" element={<PageFade><CreateAuction /></PageFade>} />
        <Route path="/join" element={<PageFade><JoinAuction /></PageFade>} />
        <Route path="/lobby/:code" element={<PageFade><Lobby /></PageFade>} />
        <Route path="/auction/:code" element={<PageFade><Auction /></PageFade>} />
        <Route path="/results/:code" element={<PageFade><Results /></PageFade>} />
        <Route path="/tournament/:code" element={<PageFade><Tournament /></PageFade>} />
        <Route path="/match/:code/:fixtureId" element={<PageFade><MatchCentre /></PageFade>} />
        <Route path="/demo" element={<PageFade><MatchCentre /></PageFade>} />
        <Route path="/stats/:code" element={<PageFade><Stats /></PageFade>} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}

export default function App() {
  const ready = useAppStore((s) => s.ready);
  const error = useAppStore((s) => s.error);
  const init = useAppStore((s) => s.init);

  useEffect(() => {
    void init();
  }, [init]);

  return (
    <MotionConfig reducedMotion="user">
      <BrowserRouter>
        <ScrollToTop />
        {ready ? <AnimatedRoutes /> : <BootScreen error={error} onRetry={() => void init()} />}
        <Toaster />
      </BrowserRouter>
    </MotionConfig>
  );
}
