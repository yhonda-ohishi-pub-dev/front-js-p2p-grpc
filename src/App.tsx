import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { MainLayout } from './components/layout/MainLayout';
import { Login, AuthCallback, Dashboard, GrpcTest } from './pages';
import { useAuthStore } from './stores/authStore';
import { useEffect } from 'react';

const AUTH_URL = import.meta.env.VITE_AUTH_URL || 'https://cf-wbrtc-auth.m-tama-ramu.workers.dev';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useAuthStore();
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}

function AuthProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isReady, login, setReady } = useAuthStore();

  useEffect(() => {
    // Check authentication on app load
    const checkAuth = async () => {
      if (isAuthenticated) {
        setReady(true);
        return;
      }

      try {
        const response = await fetch(`${AUTH_URL}/api/me`, {
          credentials: 'include',
        });

        if (response.ok) {
          const data = await response.json();
          login({
            id: data.userId,
            email: data.email,
            displayName: data.displayName || data.email,
          });
        }
      } catch {
        // Not authenticated
      }
      setReady(true);
    };

    checkAuth();
  }, [isAuthenticated, login, setReady]);

  if (!isReady) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-gray-500">Loading...</div>
      </div>
    );
  }

  return <>{children}</>;
}

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          {/* Public routes */}
          <Route path="/login" element={<Login />} />
          <Route path="/auth/callback" element={<AuthCallback />} />

          {/* Protected routes */}
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <MainLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<Dashboard />} />
            <Route path="apps" element={<Dashboard />} />
            <Route path="messages" element={<Dashboard />} />
            <Route path="grpc-test" element={<GrpcTest />} />
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
