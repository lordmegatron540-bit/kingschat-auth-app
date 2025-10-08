import React, { useState, useEffect, useCallback } from 'react';
import { LogIn, LogOut, Send, RefreshCw, User, CheckCircle } from 'lucide-react';
import kingsChatWebSdk from 'kingschat-web-sdk';
import 'kingschat-web-sdk/dist/stylesheets/style.min.css';

export default function KingsChatAuthApp() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authToken, setAuthToken] = useState(null);
  const [refreshToken, setRefreshToken] = useState(null);
  const [userInfo, setUserInfo] = useState(null);
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);

  // Decode JWT to extract user ID
  const decodeJWT = (token) => {
    try {
      const base64Url = token.split('.')[1];
      const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
      const jsonPayload = decodeURIComponent(
        atob(base64)
          .split('')
          .map(c => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
          .join('')
      );
      return JSON.parse(jsonPayload);
    } catch (error) {
      console.error('❌ Error decoding JWT:', error);
      return {};
    }
  };

  // Fetch profile with retry logic
  const fetchProfile = async (token, retries = 3, delay = 1000) => {
    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        console.log(`📞 Fetching profile (attempt ${attempt}/${retries}) from https://connect.kingsch.at/api/profile...`);
        const response = await fetch('https://connect.kingsch.at/api/profile', {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
          },
        });

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }

        const profile = await response.json();
        console.log('📜 Raw profile response:', profile);

        if (!profile?.user?.id || !profile?.email?.address) {
          throw new Error('Invalid profile structure');
        }

        return {
          userId: profile.user.id,
          name: profile.user.name || '',
          email: profile.email.address,
          avatar: profile.user.avatar_url || '',
        };
      } catch (error) {
        console.error(`❌ Profile fetch attempt ${attempt} failed:`, error.message);
        if (attempt < retries) {
          console.log(`⏳ Retrying in ${delay}ms...`);
          await new Promise(resolve => setTimeout(resolve, delay));
          continue;
        }
        throw error;
      }
    }
  };

  // Memoize handleOAuthCallback to stabilize it for useEffect
  const handleOAuthCallback = useCallback(async (token, params) => {
    console.log('🎉 OAuth callback received:', { token, params: Object.fromEntries(params) });
    setAuthToken(token);
    sessionStorage.setItem('kc_auth_token', token);

    const refresh = params.get('refresh_token') || params.get('refreshToken') || '';
    if (refresh) {
      setRefreshToken(refresh);
      sessionStorage.setItem('kc_refresh_token', refresh);
    }

    const jwtPayload = decodeJWT(token);
    let userInfo = { userId: jwtPayload.sub || params.get('userId') || params.get('user_id') || 'Unknown' };

    try {
      userInfo = await fetchProfile(token);
      console.log('👤 Fetched user profile:', userInfo);
    } catch (error) {
      console.error('❌ Error fetching profile:', error.message);
      setStatus(`✅ Authentication successful, but failed to fetch profile: ${error.message}`);
    }

    setUserInfo(userInfo);
    setIsAuthenticated(true);
    sessionStorage.setItem('kc_user_info', JSON.stringify(userInfo));

    setStatus('✅ Authentication successful! Check console for details.');
    window.history.replaceState({}, document.title, window.location.pathname);
  }, []);

  // Check for existing authentication on mount AND handle OAuth callback
  useEffect(() => {
    console.log('🔍 Checking for authentication state...');

    const urlHash = window.location.hash;
    const urlSearch = window.location.search;
    console.log('Current URL Hash:', urlHash);
    console.log('Current URL Search:', urlSearch);

    const hashParams = new URLSearchParams(urlHash.substring(1));
    const searchParams = new URLSearchParams(urlSearch);
    console.log('Hash Params:', Object.fromEntries(hashParams));
    console.log('Search Params:', Object.fromEntries(searchParams));

    const accessToken = hashParams.get('access_token') || hashParams.get('token') || searchParams.get('access_token') || searchParams.get('token');
    if (accessToken) {
      console.log('✅ Found access token:', accessToken);
      handleOAuthCallback(accessToken, hashParams.size > 0 ? hashParams : searchParams);
      return;
    }

    const storedToken = sessionStorage.getItem('kc_auth_token');
    const storedRefresh = sessionStorage.getItem('kc_refresh_token');
    const storedUser = sessionStorage.getItem('kc_user_info');

    if (storedToken && storedRefresh && storedUser) {
      console.log('✅ Found stored authentication');
      setAuthToken(storedToken);
      setRefreshToken(storedRefresh);
      setUserInfo(JSON.parse(storedUser));
      setIsAuthenticated(true);
    } else {
      console.log('ℹ️ No authentication found');
    }

    const handleMessage = (event) => {
      console.log('📨 Message received:', {
        origin: event.origin,
        data: event.data,
        dataType: typeof event.data,
      });

      if (event.origin.includes('kingsch.at') || event.origin.includes('kingschat')) {
        console.log('✅ Message is from KingsChat domain!');
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        console.log('Parsed Data:', data);

        if (data.accessToken || data.token || data.access_token) {
          const token = data.accessToken || data.token || data.access_token;
          console.log('🔑 Token found:', token);
          console.log('👤 AUTH RESPONSE:', {
            accessToken: token,
            refreshToken: data.refreshToken,
            expiresInMillis: data.expiresInMillis,
          });

          handleOAuthCallback(token, new URLSearchParams());
        }
      } else {
        console.log('⚠️ Message from unknown origin, ignoring');
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [handleOAuthCallback]);

  const loginOptions = {
    clientId: process.env.REACT_APP_KINGSCHAT_CLIENT_ID || '7ae2b587-7493-47bd-869d-a206010802f0',
    scopes: ['profile', 'message', 'conference_call'],
  };

  const loginWithKingsChat = () => {
    setLoading(true);
    setStatus('Initiating login...');

    console.log('🚀 LOGIN INITIATED - Starting KingsChat authentication...');

    kingsChatWebSdk.login(loginOptions)
      .then(authResponse => {
        console.log('🎉 AUTHENTICATION SUCCESSFUL!');
        console.log('📦 RAW RESPONSE OBJECT:', authResponse);
        console.log('🔍 RESPONSE ANALYSIS:', { type: typeof authResponse, keys: Object.keys(authResponse) });

        const token = authResponse.accessToken;
        const refresh = authResponse.refreshToken;
        const expiresIn = authResponse.expiresInMillis;
        console.log('🔑 TOKEN INFORMATION:', { accessToken: token, refreshToken: refresh, expiresInMillis: expiresIn });

        handleOAuthCallback(token, new URLSearchParams());
      })
      .catch(error => {
        console.error('❌ AUTHENTICATION FAILED:', error);
        setStatus(`Login error: ${error.message}`);
        setLoading(false);
      });
  };

  const refreshTokenFunc = async () => {
    if (!refreshToken) {
      setStatus('No refresh token available');
      return;
    }

    setLoading(true);
    setStatus('Refreshing authentication token...');

    try {
      const refreshOptions = {
        clientId: loginOptions.clientId,
        refreshToken: refreshToken,
      };

      const authResponse = await kingsChatWebSdk.refreshAuthenticationToken(refreshOptions);

      setAuthToken(authResponse.accessToken);
      setRefreshToken(authResponse.refreshToken);
      sessionStorage.setItem('kc_auth_token', authResponse.accessToken);
      sessionStorage.setItem('kc_refresh_token', authResponse.refreshToken);

      // Fetch updated profile after refresh
      let userInfo = { userId: decodeJWT(authResponse.accessToken).sub || 'Unknown' };
      try {
        userInfo = await fetchProfile(authResponse.accessToken);
        console.log('👤 Fetched user profile after refresh:', userInfo);
      } catch (error) {
        console.error('❌ Error fetching profile after refresh:', error.message);
        setStatus(`Token refreshed, but failed to fetch profile: ${error.message}`);
      }

      setUserInfo(userInfo);
      sessionStorage.setItem('kc_user_info', JSON.stringify(userInfo));

      setStatus('Token refreshed successfully!');
    } catch (error) {
      setStatus(`Refresh error: ${error.message}`);
      console.error('Token refresh failed:', error);
    } finally {
      setLoading(false);
    }
  };

  const sendKingsChatMessage = async () => {
    if (!message.trim()) {
      setStatus('Please enter a message');
      return;
    }

    setLoading(true);
    setStatus('Sending message...');

    try {
      const sendMessageOptions = {
        accessToken: authToken,
        message: message,
        userIdentifier: 'default_chat', // Replace with actual userIdentifier
      };

      await kingsChatWebSdk.sendMessage(sendMessageOptions);

      setStatus('Message sent successfully!');
      setMessage('');
    } catch (error) {
      setStatus(`Send error: ${error.message}`);
      console.error('Message send failed:', error);
    } finally {
      setLoading(false);
    }
  };

  const logout = () => {
    setIsAuthenticated(false);
    setAuthToken(null);
    setRefreshToken(null);
    setUserInfo(null);
    setMessage('');
    setStatus('Logged out successfully');
    sessionStorage.removeItem('kc_auth_token');
    sessionStorage.removeItem('kc_refresh_token');
    sessionStorage.removeItem('kc_user_info');
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-purple-600 via-blue-600 to-indigo-700 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-8">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 bg-gradient-to-br from-purple-500 to-blue-500 rounded-full mb-4">
            <User className="w-8 h-8 text-white" />
          </div>
          <h1 className="text-3xl font-bold text-gray-800 mb-2">KingsChat Auth</h1>
          <p className="text-gray-600">Secure authentication portal</p>
        </div>

        {!isAuthenticated ? (
          <div className="space-y-4">
            <button
              className="kc-web-sdk-btn w-full bg-gradient-to-r from-purple-600 to-blue-600 text-white py-3 px-6 rounded-lg font-semibold hover:from-purple-700 hover:to-blue-700 transition-all duration-300 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              onClick={loginWithKingsChat}
              disabled={loading}
            >
              <LogIn className="w-5 h-5" />
              {loading ? 'Connecting...' : 'Login with KingsChat'}
            </button>
            <div className="text-center text-sm text-gray-500 mt-4">
              Click above to authenticate via KingsChat SDK
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="bg-green-50 border border-green-200 rounded-lg p-4 flex items-start gap-3">
              <CheckCircle className="w-5 h-5 text-green-600 flex-shrink-0 mt-0.5" />
              <div className="flex-1">
                <h3 className="font-semibold text-green-900 mb-1">Authenticated</h3>
                {userInfo && (
                  <div className="text-sm text-green-700 space-y-1">
                    <p><strong>User ID:</strong> {userInfo.userId || 'N/A'}</p>
                    <p><strong>Name:</strong> {userInfo.name || 'N/A'}</p>
                    <p><strong>Email:</strong> {userInfo.email || 'N/A'}</p>
                    {userInfo.avatar && (
                      <p><strong>Avatar:</strong> <img src={userInfo.avatar} alt="Profile" className="inline-block w-8 h-8 rounded-full" /></p>
                    )}
                  </div>
                )}
                <p className="text-xs text-green-600 mt-2 italic">
                  ℹ️ Check browser console for authentication details
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <label className="block text-sm font-medium text-gray-700">
                Send Message
              </label>
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Type your message here..."
                className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-transparent resize-none"
                rows={3}
              />
              <button
                onClick={sendKingsChatMessage}
                disabled={loading || !message.trim()}
                className="w-full bg-blue-600 text-white py-3 px-6 rounded-lg font-semibold hover:bg-blue-700 transition-all duration-300 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Send className="w-5 h-5" />
                {loading ? 'Sending...' : 'Send Message'}
              </button>
            </div>

            <div className="flex gap-3">
              <button
                onClick={refreshTokenFunc}
                disabled={loading}
                className="flex-1 bg-gray-100 text-gray-700 py-3 px-4 rounded-lg font-semibold hover:bg-gray-200 transition-all duration-300 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <RefreshCw className="w-4 h-4" />
                Refresh Token
              </button>
              <button
                onClick={logout}
                className="flex-1 bg-red-100 text-red-700 py-3 px-4 rounded-lg font-semibold hover:bg-red-200 transition-all duration-300 flex items-center justify-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                Logout
              </button>
            </div>
          </div>
        )}

        {status && (
          <div
            className={`mt-6 p-4 rounded-lg text-sm ${
              status.includes('error') || status.includes('failed')
                ? 'bg-red-50 text-red-700 border border-red-200'
                : 'bg-blue-50 text-blue-700 border border-blue-200'
            }`}
          >
            {status}
          </div>
        )}

        <div className="mt-8 pt-6 border-t border-gray-200 text-center text-xs text-gray-500">
          Powered by KingsChat Web SDK
        </div>
      </div>
    </div>
  );
}