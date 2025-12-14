import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { MainLayout } from './components/layout/MainLayout';
import { Login, Dashboard, GrpcTest } from './pages';
import { useAuthStore, authClient } from './stores/authStore';
import { useEffect } from 'react';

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
    const checkAuth = async () => {
      // First, check if we have a token in URL (OAuth callback)
      const token = await authClient.handleCallback();
      if (token) {
        // Verify the token and get user info
        const user = await authClient.verifyToken();
        if (user) {
          login({
            id: user.userId,
            email: user.email,
            displayName: user.name || user.email,
          });
          setReady(true);
          return;
        }
      }

      // If already authenticated, verify token is still valid
      if (isAuthenticated || authClient.isLoggedIn()) {
        const user = await authClient.verifyToken();
        if (user) {
          login({
            id: user.userId,
            email: user.email,
            displayName: user.name || user.email,
          });
        }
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
