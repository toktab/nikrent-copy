import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import DetectionPage from './pages/DetectionPage';
import TracePage from './pages/TracePage';
import { AuthGate } from './components/AuthGate';
import { DataGate } from './components/DataGate';
import { ErrorBoundary } from './components/ErrorBoundary';
import { installGlobalErrorHandlers } from './lib/errorLog';
import { installActivityLog } from './lib/activityLog';
import { installVersionWatch } from './lib/appVersion';
import { UpdateBanner } from './components/UpdateBanner';
import { useEditorStore } from './store/useEditorStore';
import './styles.css';

const LogsPage = lazy(() => import('./pages/LogsPage'));

installGlobalErrorHandlers();
// Notice when a newer deploy is live and this tab's code is out of date.
installVersionWatch();

const container = document.getElementById('root');
if (!container) throw new Error('#root not found');

/** Simple pathname check: /detection shows the standalone detection page,
 *  /trace the PDF tracing workspace, and everything else the main formwork
 *  editor. No router needed — the three share zero state and zero components,
 *  and the two PDF pages are deliberately their own tab: the whole screen is
 *  the architect's drawing, with none of the editor around it. */
const path = window.location.pathname;
const isDetectionPage = path === '/detection';
const isTracePage = path === '/trace';
const isLogsPage = path === '/logs';

// Every user-facing edit in the editor goes in the activity log (ლოგები).
if (!isDetectionPage && !isTracePage && !isLogsPage) installActivityLog(useEditorStore);

createRoot(container).render(
  <StrictMode>
    <ErrorBoundary>
      {/* Above every page: the login screen and the PDF pages go stale too. */}
      <UpdateBanner />
      {isDetectionPage ? (
        <DetectionPage />
      ) : isTracePage ? (
        <TracePage />
      ) : isLogsPage ? (
        // Signed in, but without the editor's data: the log is all it needs.
        <AuthGate>
          <Suspense fallback={null}>
            <LogsPage />
          </Suspense>
        </AuthGate>
      ) : (
        <AuthGate>
          <DataGate>
            <App />
          </DataGate>
        </AuthGate>
      )}
    </ErrorBoundary>
  </StrictMode>,
);
