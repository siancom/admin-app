import { StrictMode, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import PublicBookingTicketPage from './components/PublicBookingTicketPage.jsx'

const PublicArticlePage = lazy(() => import('./components/PublicArticlePage.jsx'))
const PublicArticlesHubPage = lazy(() => import('./components/PublicArticlesHubPage.jsx'))
const PublicReviewsPage = lazy(() => import('./components/PublicReviewsPage.jsx'))
const App = lazy(() => import('./App.jsx'))

// Detect public E-Ticket route: `/t/<bookingId>` or `/?ticket=<bookingId>`
const getPublicTicketId = () => {
  if (typeof window === 'undefined') return null
  const pathname = window.location.pathname || ''
  const match = pathname.match(/^\/t\/([^/?#]+)/)
  if (match && match[1]) {
    try {
      return decodeURIComponent(match[1])
    } catch {
      return match[1]
    }
  }
  const params = new URLSearchParams(window.location.search)
  const qTicket = params.get('ticket')
  return qTicket ? qTicket.trim() : null
}

const publicTicketId = getPublicTicketId()

// Detect public Knowledge Article route: `/a/<articleId>` or `/?article=<articleId>`
const getPublicArticleId = () => {
  if (typeof window === 'undefined') return null
  const pathname = window.location.pathname || ''
  const match = pathname.match(/^\/a\/([^/?#]+)/)
  if (match && match[1]) {
    try {
      return decodeURIComponent(match[1])
    } catch {
      return match[1]
    }
  }
  const params = new URLSearchParams(window.location.search)
  const qArticle = params.get('article')
  return qArticle ? qArticle.trim() : null
}

const publicArticleId = getPublicArticleId()

// Detect public Customer Hub routes: `/reviews` or `/articles`
const getPublicHubRoute = () => {
  if (typeof window === 'undefined') return null
  const pathname = (window.location.pathname || '').replace(/\/+$/, '')
  if (pathname === '/reviews') return 'reviews'
  if (pathname === '/articles') return 'articles'
  return null
}

const publicHubRoute = getPublicHubRoute()

// Prevent iOS Safari gesture zoom (pinch-to-zoom)
if (typeof document !== 'undefined') {
  document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gesturechange', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gestureend', (e) => e.preventDefault(), { passive: false });
}

// Global safety fallback for WebKit / Safari legacy scopes
if (typeof window !== 'undefined') {
  window.user = window.user || null;
}

window.addEventListener('vite:preloadError', () => {
  const lastReload = sessionStorage.getItem('iris_chunk_reload_ts')
  const now = Date.now()
  if (!lastReload || now - Number(lastReload) > 10000) {
    sessionStorage.setItem('iris_chunk_reload_ts', String(now))
    window.location.reload()
  }
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      {publicTicketId ? (
        <PublicBookingTicketPage ticketId={publicTicketId} />
      ) : publicArticleId ? (
        <Suspense fallback={null}>
          <PublicArticlePage articleId={publicArticleId} />
        </Suspense>
      ) : publicHubRoute === 'reviews' ? (
        <Suspense fallback={null}>
          <PublicReviewsPage />
        </Suspense>
      ) : publicHubRoute === 'articles' ? (
        <Suspense fallback={null}>
          <PublicArticlesHubPage />
        </Suspense>
      ) : (
        <Suspense fallback={null}>
          <App />
        </Suspense>
      )}
    </ErrorBoundary>
  </StrictMode>,
)
