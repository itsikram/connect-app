import axios, {
  AxiosInstance,
  AxiosResponse,
  AxiosError,
  AxiosRequestConfig,
} from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DeviceEventEmitter } from 'react-native';
import { holdBackground, isBackgroundHeld } from './backgroundWork';
import config, { API_ENDPOINTS } from './config';
import {
  canFailover,
  failoverFrom,
  getServerList,
  resolveApiBaseUrl,
} from './serverUrl';

// Type definitions
interface LoginData {
  email: string;
  password: string;
}

interface SignupData {
  email: string;
  password: string;
  name?: string;
  [key: string]: any;
}

interface GoogleSignInData {
  googleId: string;
  email: string;
  name: string;
  photo?: string;
  familyName?: string;
  givenName?: string;
  idToken: string;
}

interface PasswordChangeData {
  oldPassword: string;
  newPassword: string;
}

interface AuthResponse {
  accessToken: string;
  user?: any;
  message?: string;
}

interface FaceFrames {
  frames: string[];
  /** Signing in: this phone's tokens (lib/faceDevices.ts). */
  faceDevices?: string[];
}

export type AuthRequestConfig = AxiosRequestConfig & {
  skipAuthRefresh?: boolean;
  _retry?: boolean;
  _retryNotModified?: boolean;
  _failoverCount?: number;
};

// With a backup server available, reads give up on a hung server sooner.
const FAILOVER_GET_TIMEOUT_MS = 12000;

const serverOriginOf = (baseURL?: string): string =>
  String(baseURL || '').replace(/\/api\/?$/, '').replace(/\/+$/, '');

interface DebugAuthResult {
  user: string | null;
  token: string | null;
  error?: string;
}

// Helper function to check if token exists and has valid format
// Removed excessive logging to prevent console spam and performance issues
const isValidToken = (token: string | null): boolean => {
  if (!token) return false;

  // Check if token has the expected JWT format (3 parts separated by dots)
  const parts = token.split('.');
  if (parts.length !== 3) {
    // Only log errors, not valid tokens (to reduce console spam)
    return false;
  }

  return true;
};

// Token cache to avoid AsyncStorage reads on every request
let cachedToken: string | null = null;
let tokenCacheTime: number = 0;
const TOKEN_CACHE_DURATION = 30000; // Cache for 30 seconds

// Function to get token with caching
const getCachedToken = async (): Promise<string | null> => {
  const now = Date.now();
  // Return cached token if still valid
  if (cachedToken && now - tokenCacheTime < TOKEN_CACHE_DURATION) {
    return cachedToken;
  }

  // Fetch fresh token
  try {
    const token = await AsyncStorage.getItem('authToken');
    cachedToken = token;
    tokenCacheTime = now;
    return token;
  } catch (error) {
    console.error('❌ Error getting auth token:', error);
    return null;
  }
};

export const getAuthToken = getCachedToken;

// Function to clear token cache (call when token changes)
export const clearTokenCache = () => {
  cachedToken = null;
  tokenCacheTime = 0;
};

// Emitted once when the server rejects the stored token; AuthContext then
// logs out so the user lands on Login instead of a shell where nothing loads.
export const SESSION_EXPIRED_EVENT = 'auth:sessionExpired';
let sessionExpiredNotified = false;
export const resetSessionExpiredNotice = () => {
  sessionExpiredNotified = false;
};

const API_TIMEOUT = config.API_TIMEOUT;
const FACE_REQUEST_TIMEOUT_MS = 90000;

// Create axios instance with default configuration
const api: AxiosInstance = axios.create({
  baseURL: config.API_BASE_URL,
  timeout: API_TIMEOUT,
  headers: {
    'User-Agent': 'MyCustomUserAgent',
    'Access-Control-Allow-Origin': '*',
    // API responses are user- and auth-specific; do not reuse browser caches.
    'Cache-Control': 'no-store',
    Pragma: 'no-cache',
  },
});

// Only log API config once on module load (not on every request)
if (__DEV__) {
  console.log('API Base URL:', config.API_BASE_URL);
  console.log('API Timeout:', config.API_TIMEOUT);
}

// An upload must not stop when the person leaves the app: a photo, a video or
// a voice message keeps the app working off the screen until it is up. The
// request that follows it (the post itself, after its photos) starts within
// UPLOAD_LINGER_MS and is kept until it is answered. Only an upload holds on
// for that extra time: the app's routine requests must not keep each other
// going for ever.
const UPLOAD_LINGER_MS = 8000;
const UPLOAD_HOLD_MAX_MS = 30 * 60 * 1000;

const holdForUpload = (config: any) => {
  const method = String(config.method || 'get').toLowerCase();
  const upload = config.data instanceof FormData;
  const follows = method !== 'get' && isBackgroundHeld('upload');
  if (!upload && !follows) return;
  config._releaseBackground?.();
  config._releaseBackground = holdBackground('upload', {
    lingerMs: upload ? UPLOAD_LINGER_MS : 0,
    maxMs: UPLOAD_HOLD_MAX_MS,
  });
};

const releaseUpload = (config: any) => {
  const release = config?._releaseBackground;
  if (!release) return;
  config._releaseBackground = undefined;
  release();
};

// Request interceptor to add auth token (optimized with caching)
api.interceptors.request.use(
  async (config: any) => {
    // The server URL can change at runtime (see serverUrl.ts).
    config.baseURL = await resolveApiBaseUrl();
    // On a phone axios labels a form without a type as url-encoded, and Android
    // then refuses to send it ("Network Error"). React Native adds the boundary.
    if (config.data instanceof FormData && !/multipart/i.test(String(config.headers?.['Content-Type'] || ''))) {
      config.headers = config.headers || {};
      config.headers['Content-Type'] = 'multipart/form-data';
    }
    if (
      canFailover() &&
      String(config.method || 'get').toLowerCase() === 'get' &&
      config.timeout === API_TIMEOUT
    ) {
      config.timeout = FAILOVER_GET_TIMEOUT_MS;
    }
    try {
      const token = await getCachedToken();

      if (token && isValidToken(token)) {
        if (!config.headers) {
          config.headers = {};
        }
        config.headers.Authorization = token;
      } else {
        if (token && !isValidToken(token)) {
          // Clear cache and storage
          clearTokenCache();
          await AsyncStorage.multiRemove(['authToken', 'user']);
        }
      }
    } catch (error) {
      console.error('❌ Error getting auth token:', error);
    }
    // Last: nothing after this can fail and leave the hold behind.
    holdForUpload(config);
    return config;
  },
  (error: AxiosError) => {
    return Promise.reject(error);
  },
);

// Response interceptor for error handling
api.interceptors.response.use(
  (response: AxiosResponse) => {
    releaseUpload(response.config);
    return response;
  },
  async (error: AxiosError) => {
    releaseUpload(error.config);
    const originalRequest = error.config as AuthRequestConfig;

    // Failover: when this server is down, retry at once on the next one.
    // Unreachable (no response) is safe to retry for any request; other 5xx
    // errors and timeouts only for GET, so a POST that may have run is never
    // sent twice.
    // isCancel is a type guard that would narrow `error` to never below.
    const cancelled = axios.isCancel(error as unknown);
    if (originalRequest && !cancelled && canFailover()) {
      const status = error.response?.status;
      const isGet =
        String(originalRequest.method || 'get').toLowerCase() === 'get';
      const isTimeout =
        error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT';
      const isUnreachable = !error.response && !isTimeout;
      const isServerDown =
        (status !== undefined && [502, 503, 504].includes(status)) ||
        (status !== undefined && status >= 500 && isGet) ||
        (isTimeout && isGet);
      const tried = originalRequest._failoverCount || 0;

      if ((isUnreachable || isServerDown) && tried < getServerList().length - 1) {
        const failedServer = serverOriginOf(originalRequest.baseURL);
        if (failedServer && failoverFrom(failedServer)) {
          originalRequest._failoverCount = tried + 1;
          // The request interceptor points the retry at the new server.
          return api.request(originalRequest);
        }
      }
    }

    // A 304 has no response body. The app has no HTTP response cache to read
    // from, so retry once without conditional-cache headers to get the data.
    if (
      error.response?.status === 304 &&
      originalRequest &&
      !originalRequest._retryNotModified
    ) {
      originalRequest._retryNotModified = true;
      originalRequest.headers = {
        ...originalRequest.headers,
        'Cache-Control': 'no-cache',
        Pragma: 'no-cache',
      };
      originalRequest.params = {
        ...(originalRequest.params || {}),
        _cacheBust: Date.now(),
      };
      return api.request(originalRequest);
    }

    // Handle 401 Unauthorized errors
    if (
      error.response?.status === 401 &&
      !originalRequest.skipAuthRefresh &&
      !originalRequest._retry
    ) {
      originalRequest._retry = true;

      try {
        // Only a request that carried the stored token proves the session is
        // dead; a late 401 for an older token must not end a newer session.
        const sentToken = (originalRequest.headers as any)?.Authorization;
        if (sentToken && sentToken === (await AsyncStorage.getItem('authToken'))) {
          // Clear token cache and stored auth data
          clearTokenCache();
          await AsyncStorage.multiRemove(['authToken', 'user']);
          console.log('Session expired, please login again');
          if (!sessionExpiredNotified) {
            sessionExpiredNotified = true;
            DeviceEventEmitter.emit(SESSION_EXPIRED_EVENT);
          }
        }
      } catch (storageError) {
        console.error('Error clearing auth data:', storageError);
      }
    }

    // Handle JWT verification errors (500 status with JWT error)
    if (
      error.response?.status === 500 &&
      (error.response?.data as any)?.message?.includes('JsonWebTokenError')
    ) {
      console.log(
        '🚨 JWT verification failed - token may be expired or invalid',
      );
      try {
        // Clear token cache and stored auth data
        clearTokenCache();
        await AsyncStorage.multiRemove(['authToken', 'user']);
        console.log('🗑️ Cleared invalid token from storage');
      } catch (storageError) {
        console.error('Error clearing auth data:', storageError);
      }
    }

    // Handle network errors
    if (!error.response) {
      // Only log network errors in development to reduce noise in production
      if (__DEV__) {
        console.error('Network error:', error.message);
        console.error('Network error details:', {
          code: error.code,
          message: error.message,
          config: {
            url: error.config?.url,
            method: error.config?.method,
            baseURL: error.config?.baseURL,
            timeout: error.config?.timeout,
          },
        });
      }
      // You can show a network error message to the user
    }

    return Promise.reject(error);
  },
);

// API service methods
export const authAPI = {
  login: (
    email: string,
    password: string,
  ): Promise<AxiosResponse<AuthResponse>> =>
    // A refused sign-in says nothing about the account in use (adding another one)
    api.post(API_ENDPOINTS.AUTH.LOGIN, { email, password }, { skipAuthRefresh: true } as AuthRequestConfig),

  signup: (userData: SignupData): Promise<AxiosResponse<AuthResponse>> =>
    api.post(API_ENDPOINTS.AUTH.REGISTER, userData, { skipAuthRefresh: true } as AuthRequestConfig),

  googleSignIn: (
    googleData: GoogleSignInData,
  ): Promise<AxiosResponse<AuthResponse>> =>
    api.post('/auth/google-signin', googleData, { skipAuthRefresh: true } as AuthRequestConfig),

  logout: (): Promise<AxiosResponse> => api.post('/auth/logout'),

  refreshToken: (): Promise<AxiosResponse<AuthResponse>> =>
    api.post('/auth/refresh'),
  // The face service can need ~10 s to load its models after being idle, on
  // top of uploading ~0.8 MB of frames over mobile data; the default API
  // timeout would cut that off. Same allowance as the web app.
  faceLogin: (data: FaceFrames): Promise<AxiosResponse<AuthResponse>> =>
    api.post('/auth/face/login', data, {
      skipAuthRefresh: true,
      timeout: FACE_REQUEST_TIMEOUT_MS,
    } as AuthRequestConfig),
  faceRegister: (data: FaceFrames): Promise<AxiosResponse> =>
    api.post('/auth/face/register', data, {
      skipAuthRefresh: true,
      timeout: FACE_REQUEST_TIMEOUT_MS,
    } as AuthRequestConfig),
  faceRemove: (): Promise<AxiosResponse> => api.post('/auth/face/remove'),
  // Device sign-in (fingerprint / face / screen lock). The secret comes back
  // once from enroll and is kept in secure storage (lib/deviceSecurity.ts).
  deviceEnroll: (data: {
    deviceId: string;
    deviceName?: string;
    platform?: string;
  }): Promise<AxiosResponse<{ success: boolean; credentialId: string; secret: string }>> =>
    api.post('/auth/device/enroll', data),
  deviceLogin: (data: {
    credentialId: string;
    secret: string;
  }): Promise<AxiosResponse<AuthResponse>> =>
    api.post('/auth/device/login', data, { skipAuthRefresh: true } as AuthRequestConfig),
  deviceRemove: (data: {
    credentialId?: string;
    deviceId?: string;
  }): Promise<AxiosResponse<{ success: boolean; removed: number }>> =>
    api.post('/auth/device/remove', data),
  faceWarmup: (): Promise<AxiosResponse> =>
    api.post('/auth/face/warmup', {}, { skipAuthRefresh: true } as AuthRequestConfig),
  forgotPassword: (email: string): Promise<AxiosResponse<{ message?: string }>> =>
    api.post('/auth/forgot-password', { email }, { skipAuthRefresh: true } as AuthRequestConfig),
  resetPassword: (
    token: string,
    password: string,
    confirmPassword: string,
  ): Promise<AxiosResponse<{ message?: string }>> =>
    api.post(
      `/auth/reset-password/${encodeURIComponent(token)}`,
      { password, confirmPassword },
      { skipAuthRefresh: true } as AuthRequestConfig,
    ),
};

export const userAPI = {
  getProfile: (profileOrUser: any): Promise<AxiosResponse> => {
    const profileId =
      typeof profileOrUser === 'string'
        ? profileOrUser
        : profileOrUser?._id || profileOrUser?.profile?._id;

    return api.get(`profile/?profileId=${profileId}`);
  },
  // checkProfile: (profileId: string): Promise<AxiosResponse> =>
  //   api.post(`profile/check`, { profileId }),

  updateProfile: (userData: any): Promise<AxiosResponse> =>
    api.post('profile/update', userData),

  updateLocation: (locationData: {
    lastLocation: {
      latitude: number;
      longitude: number;
      timestamp: number;
      accuracy?: number;
      altitude?: number;
      heading?: number;
      speed?: number;
    };
  }): Promise<AxiosResponse> => api.post('profile/update', locationData),

  changePassword: (passwordData: PasswordChangeData): Promise<AxiosResponse> =>
    api.post('user/change-password', passwordData),
};

export const chatAPI = {
  getChatList: (profileId: string): Promise<AxiosResponse> =>
    // `requests`: with the people of pending connect requests.
    api.get(`/message/chatList?profileId=${profileId}&requests=1`),
  // `hide`: the person also leaves my message list, until one of us writes
  // again or asks to connect.
  deleteConversation: (
    profileId: string,
    connectId: string,
    hide = false,
  ): Promise<AxiosResponse> =>
    api.post(
      '/message/deleteConversation',
      hide ? { profileId, connectId, hide: true } : { profileId, connectId },
    ),
};

// Push notification API methods
export const pushAPI = {
  registerToken: (token: string, authToken?: string): Promise<AxiosResponse> =>
    api.post(
      '/notification/token/register',
      { token },
      authToken ? { headers: { Authorization: authToken } } : {},
    ),
  unregisterToken: (
    token: string,
    authToken?: string,
  ): Promise<AxiosResponse> =>
    api.post(
      '/notification/token/unregister',
      { token },
      authToken ? { headers: { Authorization: authToken } } : {},
    ),
  unregisterAllOtherTokens: (
    currentToken: string,
    authToken?: string,
  ): Promise<AxiosResponse> =>
    api.post(
      '/notification/token/unregister-all-others',
      { currentToken },
      authToken ? { headers: { Authorization: authToken } } : {},
    ),
  sendTest: (
    payload: { title?: string; body?: string; data?: Record<string, string> },
    authToken?: string,
  ): Promise<AxiosResponse> =>
    api.post(
      '/notification/send-test',
      payload || {},
      authToken ? { headers: { Authorization: authToken } } : {},
    ),
};

export const profileAPI = {
  follow: (profileId: string): Promise<AxiosResponse> =>
    api.post('/profile/follow', { profileId }),
  unfollow: (profileId: string): Promise<AxiosResponse> =>
    api.post('/profile/unfollow', { profileId }),
  followStatus: (profileId: string): Promise<AxiosResponse> =>
    api.get('/profile/follow-status', { params: { profileId } }),
};

export const connectAPI = {
  getConnectList: (profileId: string): Promise<AxiosResponse> =>
    api.get('/connects/getConnects', { params: { profile: profileId } }),
  getConnectRequest: (profileId: string): Promise<AxiosResponse> =>
    api.get('/connects/getRequest', { params: { profileId } }),
  getSentConnectRequest: (profileId: string): Promise<AxiosResponse> =>
    api.get('/connects/getSentRequest', { params: { profileId } }),
  getRequestStatus: (profileId: string): Promise<AxiosResponse> =>
    api.get('/connects/request-status', { params: { profileId } }),
  getRelationships: (profileId: string): Promise<AxiosResponse> =>
    api.get('/connects/relationships', { params: { profileId } }),
  updateRelationships: (profileId: string, relationTypes: string[]): Promise<AxiosResponse> =>
    api.put('/connects/relationships', { profileId, relationTypes }),
  getConnectSuggestions: (profileId: string): Promise<AxiosResponse> =>
    api.get('/connects/getSuggetions', { params: { profile: profileId } }),
  sendConnectRequest: (profileId: string, relationTypes: string[]): Promise<AxiosResponse> =>
    api.post('/connects/sendRequest', { profile: profileId, relationTypes }),
  acceptConnectRequest: (profileId: string, relationTypes: string[]): Promise<AxiosResponse> =>
    api.post(`/connects/reqAccept`, { profile: profileId, relationTypes }),
  deleteConnectRequest: (profileId: string): Promise<AxiosResponse> =>
    api.post(`/connects/reqDelete`, { profile: profileId }),
  cancelConnectRequest: (profileId: string): Promise<AxiosResponse> =>
    api.post(`/connects/removeRequest`, { profile: profileId }),
  disconnect: (profileId: string): Promise<AxiosResponse> =>
    api.post('/connects/disconnect', { profile: profileId }),
  blockUser: (connectId: string): Promise<AxiosResponse> =>
    api.post('/connects/block', { connectId }),
  unblockUser: (connectId: string): Promise<AxiosResponse> =>
    api.post('/connects/unblock', { connectId }),
  getBlockStatus: (connectId: string): Promise<AxiosResponse> =>
    api.get('/connects/block-status', { params: { connectId } }),
};

export const storyAPI = {
  getAllStories: (): Promise<AxiosResponse> => api.get('/story/'),
  getSingleStory: (storyId: string): Promise<AxiosResponse> =>
    api.get(`/story/single?storyId=${storyId}`),
  createStory: (data: {
    image: string;
    storyBg: string;
    audience: number;
  }): Promise<AxiosResponse> => api.post('/story/create', data),
  deleteStory: (storyId: string): Promise<AxiosResponse> =>
    api.post('/story/delete', { storyId }),
  addReact: (storyId: string, reactType: string): Promise<AxiosResponse> =>
    api.post('/react/addReact', { id: storyId, reactType, postType: 'story' }),
  removeReact: (storyId: string): Promise<AxiosResponse> =>
    api.post('/react/removeReact', { id: storyId, postType: 'story' }),
  addComment: (storyId: string, body: string): Promise<AxiosResponse> =>
    api.post('/comment/story/addComment', { body, storyId }),
};

// Debug function to check stored tokens
export const debugAuth = async (): Promise<DebugAuthResult> => {
  try {
    const [userData, token] = await AsyncStorage.multiGet([
      'user',
      'authToken',
    ]);
    console.log('🔍 Debug Auth Storage:');
    console.log('👤 User data:', userData[1] ? 'Found' : 'Not found');
    console.log(
      '🔑 Token:',
      token[1] ? `${token[1].substring(0, 50)}...` : 'Not found',
    );

    if (token[1]) {
      console.log('🔍 Token validation:', isValidToken(token[1]));
      console.log('📏 Token length:', token[1].length);
    }

    return { user: userData[1], token: token[1] };
  } catch (error) {
    console.error('❌ Error debugging auth:', error);
    return { user: null, token: null, error: (error as Error).message };
  }
};

// Generic API methods
export const apiService = {
  get: (url: string, config: AxiosRequestConfig = {}): Promise<AxiosResponse> =>
    api.get(url, config),
  post: (
    url: string,
    data: any = {},
    config: AxiosRequestConfig = {},
  ): Promise<AxiosResponse> => api.post(url, data, config),
  put: (
    url: string,
    data: any = {},
    config: AxiosRequestConfig = {},
  ): Promise<AxiosResponse> => api.put(url, data, config),
  delete: (
    url: string,
    config: AxiosRequestConfig = {},
  ): Promise<AxiosResponse> => api.delete(url, config),
  patch: (
    url: string,
    data: any = {},
    config: AxiosRequestConfig = {},
  ): Promise<AxiosResponse> => api.patch(url, data, config),
};

// Export the configured axios instance
export default api;
