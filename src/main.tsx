import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { AuthProvider } from './context/AuthContext.tsx';
import { FirestoreErrorBoundary } from './components/FirestoreErrorBoundary.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <FirestoreErrorBoundary>
    <AuthProvider>
      <App />
    </AuthProvider>
  </FirestoreErrorBoundary>
);
