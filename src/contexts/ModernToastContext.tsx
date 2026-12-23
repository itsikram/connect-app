import React, { createContext, useContext, useState, useCallback, useMemo, ReactNode } from 'react';
import { View, StyleSheet, Platform } from 'react-native';
import { ModernNotification } from '../components/modern';

interface Toast {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  message?: string;
  duration?: number;
}

interface ModernToastContextType {
  showToast: (toast: Omit<Toast, 'id'>) => void;
  hideToast: (id: string) => void;
}

const ModernToastContext = createContext<ModernToastContextType | undefined>(undefined);

export const useModernToast = () => {
  const context = useContext(ModernToastContext);
  if (!context) {
    throw new Error('useModernToast must be used within a ModernToastProvider');
  }
  return context;
};

interface ModernToastProviderProps {
  children: ReactNode;
}

export const ModernToastProvider: React.FC<ModernToastProviderProps> = ({ children }) => {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const showToast = useCallback((toast: Omit<Toast, 'id'>) => {
    const id = Date.now().toString();
    const newToast: Toast = {
      ...toast,
      id,
      duration: toast.duration || 4000,
    };
    
    setToasts(prev => [...prev, newToast]);
  }, []);

  const hideToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(toast => toast.id !== id));
  }, []);

  // One value for the provider's whole life: a new object per toast would
  // re-render every post and video that can show a toast.
  const value = useMemo(() => ({ showToast, hideToast }), [showToast, hideToast]);

  return (
    <ModernToastContext.Provider value={value}>
      {children}
      <View style={styles.container} pointerEvents="box-none">
        {toasts.map((toast) => (
          <ModernNotification
            key={toast.id}
            type={toast.type}
            title={toast.title}
            message={toast.message}
            duration={toast.duration}
            onClose={() => hideToast(toast.id)}
          />
        ))}
      </View>
    </ModernToastContext.Provider>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: Platform.OS === 'web' ? 102 : 52,
    left: Platform.OS === 'web' ? undefined : 0,
    right: Platform.OS === 'web' ? 16 : 0,
    width: Platform.OS === 'web' ? 380 : undefined,
    zIndex: 9999,
  },
});