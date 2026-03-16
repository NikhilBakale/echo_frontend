import React from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  ChevronRight, 
  ChevronLeft,
  Home,
  Users,
  LogOut,
  Shield,
  User
} from 'lucide-react';
import { useMenu } from '../context/MenuContext';
import { useAuth } from '../context/AuthContext';

export const NavigationMenu: React.FC = () => {
  const { isExpanded, toggleMenu } = useMenu();
  const { userData, signOut, isAdmin } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    if (window.confirm('Are you sure you want to logout?')) {
      try {
        await signOut();
        navigate('/login');
      } catch (error) {
        console.error('Logout error:', error);
        alert('Failed to logout');
      }
    }
  };

  return (
    <>
      {/* Collapsed Menu */}
      {!isExpanded && (
        <aside className="fixed top-0 left-0 h-full w-16 bg-white shadow-2xl z-40 border-r border-gray-200 flex flex-col">
          <div className="flex items-center justify-center p-4 border-b border-gray-200 h-16">
            <button
              onClick={toggleMenu}
              className="p-2 hover:bg-gray-100 rounded-lg transition-colors"
            >
              <ChevronRight className="w-5 h-5 text-gray-600" />
            </button>
          </div>
          
          <nav className="p-2 space-y-2 flex-1">
            <button 
              onClick={() => navigate('/')}
              className="flex justify-center p-2 hover:bg-gray-100 rounded transition-colors w-full"
              title="Home"
            >
              <Home className="w-5 h-5 text-gray-600" />
            </button>
            {isAdmin() && (
              <button 
                onClick={() => navigate('/user-management')}
                className="flex justify-center p-2 hover:bg-emerald-50 rounded transition-colors w-full"
                title="User Management"
              >
                <Users className="w-5 h-5 text-emerald-600" />
              </button>
            )}
          </nav>

          {/* User Info & Logout at bottom */}
          <div className="p-2 space-y-2">
            <button 
              onClick={handleLogout}
              className="flex justify-center p-2 hover:bg-red-100 rounded transition-colors w-full"
              title="Logout"
            >
              <LogOut className="w-5 h-5 text-red-600" />
            </button>
            <div className="border-t border-gray-200" />
            <div className="flex justify-center pt-1" title={userData?.email || ''}>
              <div className={`w-10 h-10 rounded-full flex items-center justify-center ${
                isAdmin() ? 'bg-gradient-to-br from-orange-500 to-red-500' : 'bg-gradient-to-br from-blue-500 to-indigo-500'
              }`}>
                {isAdmin() ? <Shield className="w-5 h-5 text-white" /> : <User className="w-5 h-5 text-white" />}
              </div>
            </div>
          </div>
        </aside>
      )}

      {/* Expanded Menu */}
      {isExpanded && (
        <aside className="fixed top-0 left-0 h-full w-64 bg-white shadow-2xl z-40 border-r border-gray-200 flex flex-col">
          <div className="flex items-center justify-between p-4 border-b border-gray-200 h-16">
            <h2 className="text-lg font-semibold">Menu</h2>
            <button
              onClick={toggleMenu}
              className="p-2 hover:bg-gray-100 rounded-lg transition-colors"
            >
              <ChevronLeft className="w-5 h-5 text-gray-600" />
            </button>
          </div>
          
          <nav className="p-4 space-y-2 flex-1 overflow-y-auto">
            <button 
              onClick={() => navigate('/')}
              className="flex items-center space-x-3 px-3 py-2 rounded-lg hover:bg-gray-100 transition-colors duration-300 w-full text-left"
            >
              <Home className="w-5 h-5 text-gray-600" />
              <span>Home</span>
            </button>

            {isAdmin() && (
              <button 
                onClick={() => navigate('/user-management')}
                className="flex items-center space-x-3 px-3 py-2 rounded-lg hover:bg-emerald-50 transition-colors duration-300 w-full text-left"
              >
                <Users className="w-5 h-5 text-emerald-600" />
                <span>User Management</span>
              </button>
            )}
          </nav>

          {/* User Info & Logout at bottom */}
          <div className="p-4 space-y-3">
            {/* Logout Button */}
            <button 
              onClick={handleLogout}
              className="flex items-center space-x-3 px-3 py-2 rounded-lg hover:bg-red-100 transition-colors duration-300 w-full text-left text-red-600 font-medium"
            >
              <LogOut className="w-5 h-5" />
              <span>Logout</span>
            </button>

            <div className="border-t border-gray-200" />

            {/* User Profile Card */}
            <div className="bg-gradient-to-br from-slate-50 to-slate-100 rounded-lg p-3 border border-gray-200">
              <div className="flex items-center space-x-3">
                <div className={`w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 ${
                  isAdmin() ? 'bg-gradient-to-br from-orange-500 to-red-500' : 'bg-gradient-to-br from-blue-500 to-indigo-500'
                }`}>
                  {isAdmin() ? <Shield className="w-5 h-5 text-white" /> : <User className="w-5 h-5 text-white" />}
                </div>
                <div className="flex-1 min-w-0">
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium ${
                    isAdmin()
                      ? 'bg-orange-100 text-orange-800 border border-orange-300'
                      : 'bg-blue-100 text-blue-800 border border-blue-300'
                  }`}>
                    {userData?.role}
                  </span>
                  <p className="text-xs text-gray-500 truncate mt-0.5">{userData?.email}</p>
                </div>
              </div>
            </div>

          </div>
        </aside>
      )}
    </>
  );
};
