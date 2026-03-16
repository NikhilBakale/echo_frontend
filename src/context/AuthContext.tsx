import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { 
  getAuth, 
  signInWithEmailAndPassword, 
  signOut as firebaseSignOut,
  onAuthStateChanged,
  User as FirebaseUser
} from 'firebase/auth';
import { ref, get } from 'firebase/database';
import { database } from '../firebase';

interface UserData {
  uid: string;
  email: string;
  role: 'admin' | 'user';
  username?: string;
  assignedServers?: string[];
  assignedStandalones?: string[];
}

interface AuthContextType {
  currentUser: FirebaseUser | null;
  userData: UserData | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  isAdmin: () => boolean;
  canAccessServer: (serverId: string) => boolean;
  canAccessStandalone: (standaloneId: string) => boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

interface AuthProviderProps {
  children: ReactNode;
}

export const AuthProvider: React.FC<AuthProviderProps> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<FirebaseUser | null>(null);
  const [userData, setUserData] = useState<UserData | null>(null);
  const [loading, setLoading] = useState(true);
  const auth = getAuth();

  // Fetch user data from database
  const fetchUserData = async (uid: string): Promise<UserData | null> => {
    try {
      const userRef = ref(database, `users/${uid}`);
      const snapshot = await get(userRef);
      
      if (snapshot.exists()) {
        const data = snapshot.val();
        return {
          uid,
          email: data.email,
          role: data.role,
          username: data.username,
          assignedServers: data.assignedServers || [],
          assignedStandalones: data.assignedStandalones || []
        };
      }
      return null;
    } catch (error) {
      console.error('Error fetching user data:', error);
      return null;
    }
  };

  // Monitor auth state changes
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setCurrentUser(user);
      
      if (user) {
        const data = await fetchUserData(user.uid);
        setUserData(data);
      } else {
        setUserData(null);
      }
      
      setLoading(false);
    });

    return unsubscribe;
  }, [auth]);

  const signIn = async (email: string, password: string) => {
    try {
      const userCredential = await signInWithEmailAndPassword(auth, email, password);
      const data = await fetchUserData(userCredential.user.uid);
      
      if (!data) {
        await firebaseSignOut(auth);
        throw new Error('User data not found in database');
      }
      
      setUserData(data);
    } catch (error: any) {
      console.error('Sign in error:', error);
      throw error;
    }
  };

  const signOut = async () => {
    try {
      await firebaseSignOut(auth);
      setUserData(null);
    } catch (error) {
      console.error('Sign out error:', error);
      throw error;
    }
  };

  const isAdmin = (): boolean => {
    return userData?.role === 'admin';
  };

  const canAccessServer = (serverId: string): boolean => {
    if (!userData) return false;
    if (userData.role === 'admin') return true;
    return userData.assignedServers?.includes(serverId) || false;
  };

  const canAccessStandalone = (standaloneId: string): boolean => {
    if (!userData) return false;
    if (userData.role === 'admin') return true;
    return userData.assignedStandalones?.includes(standaloneId) || false;
  };

  const value: AuthContextType = {
    currentUser,
    userData,
    loading,
    signIn,
    signOut,
    isAdmin,
    canAccessServer,
    canAccessStandalone
  };

  return (
    <AuthContext.Provider value={value}>
      {!loading && children}
    </AuthContext.Provider>
  );
};
