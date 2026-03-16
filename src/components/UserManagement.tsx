import React, { useState, useEffect } from 'react';
import { Users, Plus, Trash2, Edit2, Save, X, Shield, User, CheckSquare, Square } from 'lucide-react';
import { createUser, updateUserAssignments, deleteUser, subscribeToUsers, loadAllServers, loadAllStandalones } from '../firebase';
import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import { useMenu } from '../context/MenuContext';

interface UserData {
  uid: string;
  email: string;
  username?: string;
  role: 'admin' | 'user';
  assignedServers?: string[];
  assignedStandalones?: string[];
  createdAt?: string;
}

interface ServerData {
  id: string;
  name: string;
}

interface StandaloneData {
  id: string;
  name: string;
}

export const UserManagement: React.FC = () => {
  const { isAdmin } = useAuth();
  const { isExpanded } = useMenu();
  const navigate = useNavigate();
  const [users, setUsers] = useState<UserData[]>([]);
  const [servers, setServers] = useState<ServerData[]>([]);
  const [standalones, setStandalones] = useState<StandaloneData[]>([]);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingUser, setEditingUser] = useState<UserData | null>(null);
  const [loading, setLoading] = useState(false);
  
  // Form states
  const [formData, setFormData] = useState({
    username: '',
    email: '',
    password: '',
    role: 'user' as 'admin' | 'user',
    assignedServers: [] as string[],
    assignedStandalones: [] as string[]
  });

  // Redirect if not admin
  useEffect(() => {
    if (!isAdmin()) {
      navigate('/');
    }
  }, [isAdmin, navigate]);

  // Load users
  useEffect(() => {
    const unsubscribe = subscribeToUsers((usersData) => {
      const userArray = Object.entries(usersData).map(([uid, data]: [string, any]) => ({
        uid,
        ...data
      }));
      setUsers(userArray);
    });
    return unsubscribe;
  }, []);

  // Load servers
  useEffect(() => {
    const unsubscribe = loadAllServers((firebaseServers) => {
      const serverArray: ServerData[] = Object.keys(firebaseServers).map((serverKey) => ({
        id: serverKey,
        name: serverKey.replace(/^\w/, c => c.toUpperCase()).replace(/(\d+)/, ' $1')
      }));
      setServers(serverArray);
    });
    return unsubscribe;
  }, []);

  // Load standalones
  useEffect(() => {
    const unsubscribe = loadAllStandalones((firebaseStandalones) => {
      const standaloneArray: StandaloneData[] = Object.keys(firebaseStandalones).map((standaloneKey) => ({
        id: standaloneKey,
        name: standaloneKey.replace(/^\w/, c => c.toUpperCase()).replace(/(\d+)/, ' $1')
      }));
      setStandalones(standaloneArray);
    });
    return unsubscribe;
  }, []);

  const resetForm = () => {
    setFormData({
      username: '',
      email: '',
      password: '',
      role: 'user',
      assignedServers: [],
      assignedStandalones: []
    });
    setShowCreateModal(false);
    setEditingUser(null);
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      // Generate email if username is provided
      const email = formData.email || `${formData.username}@batproject.local`;
      
      await createUser(
        formData.username,
        email,
        formData.password,
        formData.role,
        formData.assignedServers,
        formData.assignedStandalones
      );

      alert('User created successfully!');
      resetForm();
    } catch (error: any) {
      console.error('Error creating user:', error);
      if (error.code === 'auth/email-already-in-use') {
        alert('This email is already in use');
      } else if (error.code === 'auth/weak-password') {
        alert('Password should be at least 6 characters');
      } else {
        alert('Failed to create user: ' + error.message);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateAssignments = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setLoading(true);

    try {
      await updateUserAssignments(
        editingUser.uid,
        formData.assignedServers,
        formData.assignedStandalones
      );
      alert('User assignments updated successfully!');
      resetForm();
    } catch (error) {
      console.error('Error updating user:', error);
      alert('Failed to update user assignments');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteUser = async (uid: string, username: string) => {
    if (window.confirm(`Are you sure you want to delete user "${username}"?`)) {
      try {
        await deleteUser(uid);
        alert('User deleted successfully!');
      } catch (error) {
        console.error('Error deleting user:', error);
        alert('Failed to delete user');
      }
    }
  };

  const openEditModal = (user: UserData) => {
    setEditingUser(user);
    setFormData({
      username: user.username || '',
      email: user.email,
      password: '',
      role: user.role,
      assignedServers: user.assignedServers || [],
      assignedStandalones: user.assignedStandalones || []
    });
    setShowCreateModal(true);
  };

  const toggleServerAssignment = (serverId: string) => {
    setFormData(prev => ({
      ...prev,
      assignedServers: prev.assignedServers.includes(serverId)
        ? prev.assignedServers.filter(id => id !== serverId)
        : [...prev.assignedServers, serverId]
    }));
  };

  const toggleStandaloneAssignment = (standaloneId: string) => {
    setFormData(prev => ({
      ...prev,
      assignedStandalones: prev.assignedStandalones.includes(standaloneId)
        ? prev.assignedStandalones.filter(id => id !== standaloneId)
        : [...prev.assignedStandalones, standaloneId]
    }));
  };

  const contentClass = `max-w-7xl mx-auto px-4 py-8 transition-all duration-300 ${isExpanded ? 'ml-64' : 'ml-16'}`;
  const headerClass = `bg-gradient-to-r from-emerald-700 via-teal-600 to-emerald-700 shadow-lg transition-all duration-300 ${isExpanded ? 'ml-64' : 'ml-16'}`;

  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-50/80 to-blue-50/30 relative">

      {/* Header */}
      <div className={headerClass}>
        <div className="max-w-7xl mx-auto px-4 py-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Users className="w-6 h-6 text-white" />
            <div>
              <h1 className="text-lg font-semibold text-white">User Management</h1>
              <p className="text-sm text-emerald-100">Manage users and their permissions</p>
            </div>
          </div>
          <button
            onClick={() => setShowCreateModal(true)}
            className="flex items-center gap-2 px-4 py-2 bg-white/20 text-white rounded-lg hover:bg-white/30 transition-colors text-sm font-medium"
          >
            <Plus className="w-4 h-4" />
            Create User
          </button>
        </div>
      </div>

      <div className={contentClass}>
        <div className="max-w-7xl mx-auto">

        {/* Users Table */}
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 hover:shadow-lg hover:border-emerald-300 transition-all duration-300 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">User</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Email</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Role</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Assigned Servers</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Assigned Standalones</th>
                  <th className="px-6 py-3 text-center text-xs font-medium text-gray-500 uppercase tracking-wider">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {users.map((user) => (
                    <tr key={user.uid} className="hover:bg-emerald-50/40 transition-colors duration-200">
                      <td className="px-4 py-2">
                        <div className="flex items-center gap-3">
                          <div className={
                            user.role === 'admin'  
                              ? 'w-10 h-10 rounded-full flex items-center justify-center bg-gradient-to-br from-orange-500 to-red-500' 
                              : 'w-10 h-10 rounded-full flex items-center justify-center bg-gradient-to-br from-blue-500 to-indigo-500'
                          }>
                            {user.role === 'admin' ? (
                              <Shield className="w-5 h-5 text-white" />
                            ) : (
                              <User className="w-5 h-5 text-white" />
                            )}
                          </div>
                          <div>
                            <div className="font-medium text-gray-900">
                              {user.username || user.email.split('@')[0] || 'User'}
                            </div>
                            <div className="text-xs text-gray-500">{user.uid.slice(0, 8)}...</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-2 text-sm text-gray-700">{user.email}</td>
                      <td className="px-4 py-2">
                        <span className={
                          user.role === 'admin'  
                            ? 'inline-flex items-center px-3 py-1 rounded-full text-xs font-medium bg-orange-100 text-orange-800 border border-orange-300' 
                            : 'inline-flex items-center px-3 py-1 rounded-full text-xs font-medium bg-blue-100 text-blue-800 border border-blue-300'
                        }>
                          {user.role}
                        </span>
                      </td>
                      <td className="px-4 py-2">
                        <div className="flex flex-wrap gap-1">
                          {user.role === 'admin' && <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded text-xs font-medium">All servers</span>}
                          {user.role !== 'admin' && user.assignedServers && user.assignedServers.length > 0 && user.assignedServers.map(serverId => (
                            <span key={serverId} className="px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded text-xs font-medium">
                              {serverId}
                            </span>
                          ))}
                          {user.role !== 'admin' && (!user.assignedServers || user.assignedServers.length === 0) && <span className="text-xs text-gray-400">None</span>}
                        </div>
                      </td>
                      <td className="px-4 py-2">
                        <div className="flex flex-wrap gap-1">
                          {user.role === 'admin' && <span className="px-2 py-0.5 bg-purple-100 text-purple-800 rounded text-xs font-medium">All standalones</span>}
                          {user.role !== 'admin' && user.assignedStandalones && user.assignedStandalones.length > 0 && user.assignedStandalones.map(standaloneId => (
                            <span key={standaloneId} className="px-2 py-0.5 bg-purple-100 text-purple-800 rounded text-xs font-medium">
                              {standaloneId}
                            </span>
                          ))}
                          {user.role !== 'admin' && (!user.assignedStandalones || user.assignedStandalones.length === 0) && <span className="text-xs text-gray-400">None</span>}
                        </div>
                      </td>
                      <td className="px-4 py-2">
                        <div className="flex items-center justify-center gap-2">
                          {user.role !== 'admin' && (
                            <button
                              onClick={() => openEditModal(user)}
                              className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                              title="Edit assignments"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            onClick={() => handleDeleteUser(user.uid, user.username || user.email)}
                            className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                            title="Delete user"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
        
        {showCreateModal && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-xl shadow-2xl max-w-lg w-full max-h-[85vh] overflow-y-auto">
              {/* Modal Header */}
              <div className="bg-gradient-to-r from-emerald-700 via-teal-600 to-emerald-700 px-6 py-4 flex items-center justify-between">
                <h2 className="text-xl font-bold text-white">
                  {editingUser ? 'Edit User Assignments' : 'Create New User'}
                </h2>
                <button onClick={resetForm} className="text-white hover:bg-white hover:bg-opacity-20 rounded-full p-1">
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Modal Body */}
              <form onSubmit={editingUser ? handleUpdateAssignments : handleCreateUser} className="p-5 space-y-4">
                {/* User Info (only for new users) */}
                {!editingUser && (
                  <div className="space-y-4">
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        Username <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={formData.username}
                        onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                        className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500"
                        required
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        Email <span className="text-xs text-gray-500">(Optional)</span>
                      </label>
                      <input
                        type="email"
                        value={formData.email}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">Password</label>
                      <input
                        type="password"
                        value={formData.password}
                        onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                        className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500"
                        required
                        minLength={6}
                        placeholder="minimum 6 char."
                      />
                      
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">Role</label>
                      <select
                        value={formData.role}
                        onChange={(e) => setFormData({ ...formData, role: e.target.value as 'admin' | 'user' })}
                        className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500"
                      >
                        <option value="user">User</option>
                        <option value="admin">Admin</option>
                      </select>
                    </div>
                  </div>
                )}

                {/* Server Assignments (only for regular users) */}
                {formData.role === 'user' && (
                  <>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-3">Assigned Servers</label>
                      <div className="grid grid-cols-2 gap-2 max-h-40 overflow-y-auto border border-gray-200 rounded-lg p-3">
                        {servers.length > 0 ? (
                          servers.map(server => (
                            <button
                              key={server.id}
                              type="button"
                              onClick={() => toggleServerAssignment(server.id)}
                              className={`flex items-center gap-2 px-3 py-2 rounded-lg transition-all ${
                                formData.assignedServers.includes(server.id)
                                  ? 'bg-green-100 text-green-800 border-2 border-green-400'
                                  : 'bg-gray-50 text-gray-700 border-2 border-gray-200 hover:border-gray-300'
                              }`}
                            >
                              {formData.assignedServers.includes(server.id) ? (
                                <CheckSquare className="w-4 h-4" />
                              ) : (
                                <Square className="w-4 h-4" />
                              )}
                              <span className="text-sm font-medium">{server.name}</span>
                            </button>
                          ))
                        ) : (
                          <p className="text-sm text-gray-500 col-span-2">No servers available</p>
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-3">Assigned Standalones</label>
                      <div className="grid grid-cols-2 gap-2 max-h-40 overflow-y-auto border border-gray-200 rounded-lg p-3">
                        {standalones.length > 0 ? (
                          standalones.map(standalone => (
                            <button
                              key={standalone.id}
                              type="button"
                              onClick={() => toggleStandaloneAssignment(standalone.id)}
                              className={`flex items-center gap-2 px-3 py-2 rounded-lg transition-all ${
                                formData.assignedStandalones.includes(standalone.id)
                                  ? 'bg-purple-100 text-purple-800 border-2 border-purple-400'
                                  : 'bg-gray-50 text-gray-700 border-2 border-gray-200 hover:border-gray-300'
                              }`}
                            >
                              {formData.assignedStandalones.includes(standalone.id) ? (
                                <CheckSquare className="w-4 h-4" />
                              ) : (
                                <Square className="w-4 h-4" />
                              )}
                              <span className="text-sm font-medium">{standalone.name}</span>
                            </button>
                          ))
                        ) : (
                          <p className="text-sm text-gray-500 col-span-2">No standalones available</p>
                        )}
                      </div>
                    </div>
                  </>
                )}

                {formData.role === 'admin' && (
                  <div className="bg-orange-50 border border-orange-200 rounded-lg p-4">
                    <p className="text-sm text-orange-800">
                      <strong>Admin users</strong> have access to all servers and standalones automatically.
                    </p>
                  </div>
                )}

                {/* Actions */}
                <div className="flex gap-3 pt-4 border-t">
                  <button
                    type="submit"
                    disabled={loading}
                    className="flex-1 flex items-center justify-center gap-2 px-6 py-3 bg-gradient-to-r from-emerald-700 via-teal-600 to-emerald-700 text-white rounded-lg font-medium hover:from-emerald-800 hover:to-emerald-800 disabled:opacity-50"
                  >
                    <Save className="w-5 h-5" />
                    {loading ? 'Saving...' : (editingUser ? 'Update Assignments' : 'Create User')}
                  </button>
                  <button
                    type="button"
                    onClick={resetForm}
                    className="px-6 py-3 bg-gray-200 text-gray-700 rounded-lg font-medium hover:bg-gray-300"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
        </div>
      </div>
    </div>
  );
};
