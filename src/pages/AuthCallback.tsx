import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';

const AUTH_URL = import.meta.env.VITE_AUTH_URL || 'https://cf-wbrtc-auth.m-tama-ramu.workers.dev';

export function AuthCallback() {
  const navigate = useNavigate();
  const { login, setReady } = useAuthStore();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const checkAuth = async () => {
      try {
        // Check if user is authenticated via cookie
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
          setReady(true);
          navigate('/', { replace: true });
        } else {
          setError('Authentication failed');
        }
      } catch (err) {
        setError('Failed to verify authentication');
      }
    };

    checkAuth();
  }, [login, setReady, navigate]);

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-100">
        <div className="bg-white p-8 rounded-xl shadow-lg max-w-md w-full text-center">
          <div className="text-red-500 text-xl mb-4">Authentication Error</div>
          <p className="text-gray-600 mb-4">{error}</p>
          <button
            onClick={() => navigate('/login')}
            className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
          >
            Back to Login
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-100">
      <div className="text-gray-600">Authenticating...</div>
    </div>
  );
}
