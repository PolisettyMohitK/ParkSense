import React from 'react'
import ReactDOM from 'react-dom/client'
import { Provider } from 'react-redux'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { SnackbarProvider } from 'notistack'
import { BrowserRouter } from 'react-router-dom'
import { store } from './store'
import { ColorModeProvider } from './theme/ColorModeProvider'
import App from './App'
import { apiErrorStatus } from './api/client'
import './fonts.css'
import './index.css'
import './app.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      // Retry only transient failures (network, 5xx); a 4xx will not fix itself.
      retry: (failureCount, error) => {
        const status = apiErrorStatus(error)
        return failureCount < 2 && (status === undefined || status >= 500)
      },
      staleTime: 15000,
    },
  },
})

// Lets the app open from the home screen and without a connection. Not in development, where it would hide changes.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => undefined))
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <Provider store={store}>
      <QueryClientProvider client={queryClient}>
        <ColorModeProvider>
          <SnackbarProvider
            maxSnack={3}
            anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
            autoHideDuration={3200}
          >
            <BrowserRouter>
              <App />
            </BrowserRouter>
          </SnackbarProvider>
        </ColorModeProvider>
      </QueryClientProvider>
    </Provider>
  </React.StrictMode>,
)
