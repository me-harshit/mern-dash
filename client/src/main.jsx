import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import './theme.css';
import { ToastProvider } from './components/ui/index.js';
import { AuthProvider } from './context/AuthContext.jsx';
import App from './App.jsx';
import './lib/theme.js'; // applies light/dark before the first render

// Data router (needed for useBlocker → unsaved-changes guard); routes themselves live in <App />.
const router = createBrowserRouter([
  {
    path: '*',
    element: (
      <ToastProvider>
        <AuthProvider>
          <App />
        </AuthProvider>
      </ToastProvider>
    ),
  },
]);

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>
);
