
import 'leaflet/dist/leaflet.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, useLocation, Navigate } from 'react-router-dom';
import App from './App.tsx';
import BatDetailsPage from './components/BatDetailsPage_clean.tsx';
import BatFolderDetailPage from './components/BatFolderDetailPage.tsx';
import StandaloneBatFolderDetailPage from './components/StandaloneBatFolderDetailPage.tsx';
import { DataHistoryFullPage } from './components/DataHistoryFullPage';
import { DataHistoryMaximizePage } from './components/DataHistoryMaximizePage';
import { DataHistoryStandaloneMaximizePage } from './components/DataHistoryStandaloneMaximizePage';
import { ScheduledRecordingsFullPage } from './components/ScheduledRecordingsFullPage';
import { ScheduledRecordingsStandaloneMaximizePage } from './components/ScheduledRecordingsStandaloneMaximizePage';
import { NavigationMenu } from './components/NavigationMenu';
import { LoginPage } from './components/LoginPage';
import { UserManagement } from './components/UserManagement';
import { MenuProvider } from './context/MenuContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import './index.css';

// Protected Route Component
const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const { currentUser, loading } = useAuth();
  
  if (loading) {
    return (
      <div style={{ minHeight: '100vh', background: '#0d1117' }} />
    );
  }
  
  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }
  
  return <>{children}</>;
};

// Admin-only Route Component
const AdminRoute = ({ children }: { children: React.ReactNode }) => {
  const { isAdmin, loading } = useAuth();
  
  if (loading) {
    return (
      <div style={{ minHeight: '100vh', background: '#0d1117' }} />
    );
  }
  
  if (!isAdmin()) {
    return <Navigate to="/" replace />;
  }
  
  return <>{children}</>;
};

// Debug component to log route changes
const RouteDebugger = () => {
  const location = useLocation();
  console.log('🟢 Route changed to:', location.pathname, location);
  return null;
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <MenuProvider>
          <RouteDebugger />
          <Routes>
            {/* Public Route */}
            <Route path="/login" element={<LoginPage />} />
            
            {/* Protected Routes */}
            <Route path="/" element={
              <ProtectedRoute>
                <NavigationMenu />
                <App />
              </ProtectedRoute>
            } />
            
            <Route path="/user-management" element={
              <AdminRoute>
                <NavigationMenu />
                <UserManagement />
              </AdminRoute>
            } />
            
            <Route path="/bat/:serverNum/:clientNum/:batId" element={
              <ProtectedRoute>
                <NavigationMenu />
                <BatDetailsPage />
              </ProtectedRoute>
            } />
            
            <Route path="/folder/:serverNum/:clientNum/:folderTimestamp" element={
              <ProtectedRoute>
                <NavigationMenu />
                <BatFolderDetailPage />
              </ProtectedRoute>
            } />
            
            <Route path="/data-history-full" element={
              <ProtectedRoute>
                <NavigationMenu />
                <DataHistoryFullPage />
              </ProtectedRoute>
            } />
            
            <Route path="/data-history-maximize" element={
              <ProtectedRoute>
                <NavigationMenu />
                <DataHistoryMaximizePage />
              </ProtectedRoute>
            } />
            
            <Route path="/scheduled-recordings-full" element={
              <ProtectedRoute>
                <NavigationMenu />
                <ScheduledRecordingsFullPage />
              </ProtectedRoute>
            } />
            
            {/* Standalone routes */}
            <Route path="/standalone/:standaloneId/data-history" element={
              <ProtectedRoute>
                <NavigationMenu />
                <DataHistoryStandaloneMaximizePage />
              </ProtectedRoute>
            } />
            
            <Route path="/standalone/:standaloneId/scheduled-recordings" element={
              <ProtectedRoute>
                <NavigationMenu />
                <ScheduledRecordingsStandaloneMaximizePage />
              </ProtectedRoute>
            } />
            
            <Route path="/standalone/:standaloneId/folder/:folderId" element={
              <ProtectedRoute>
                <NavigationMenu />
                <StandaloneBatFolderDetailPage />
              </ProtectedRoute>
            } />
          </Routes>
        </MenuProvider>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>
);

