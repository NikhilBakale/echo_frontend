import React, { useState } from 'react';
import { X, ChevronUp, ChevronDown } from 'lucide-react';

interface AddStandaloneModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAdd: (standaloneNumber: number, location?: { lat: number; long: number; name: string }) => void;
  existingStandalones: string[];
}

export const AddStandaloneModal: React.FC<AddStandaloneModalProps> = ({
  isOpen,
  onClose,
  onAdd,
  existingStandalones
}) => {
  const [standaloneNumber, setStandaloneNumber] = useState(1);
  const [locationName, setLocationName] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');

  if (!isOpen) return null;

  // Find available standalone numbers
  const getAvailableNumbers = () => {
    const numbers = [];
    for (let i = 1; i <= 10; i++) {
      if (!existingStandalones.includes(`Standalone ${i}`)) {
        numbers.push(i);
      }
    }
    return numbers;
  };

  const availableNumbers = getAvailableNumbers();
  
  // Ensure we have a valid standalone number
  const validStandaloneNumber = availableNumbers.includes(standaloneNumber) ? standaloneNumber : availableNumbers[0] || 1;

  const incrementCounter = () => {
    const currentIdx = availableNumbers.indexOf(validStandaloneNumber);
    if (currentIdx < availableNumbers.length - 1) {
      setStandaloneNumber(availableNumbers[currentIdx + 1]);
    }
  };

  const decrementCounter = () => {
    const currentIdx = availableNumbers.indexOf(validStandaloneNumber);
    if (currentIdx > 0) {
      setStandaloneNumber(availableNumbers[currentIdx - 1]);
    }
  };

  const handleAdd = () => {
    const lat = parseFloat(latitude);
    const long = parseFloat(longitude);
    
    if (locationName && !isNaN(lat) && !isNaN(long)) {
      onAdd(validStandaloneNumber, { lat, long, name: locationName });
    } else {
      onAdd(validStandaloneNumber);
    }
    onClose();
    
    // Reset form
    setLocationName('');
    setLatitude('');
    setLongitude('');
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-[9999] backdrop-blur-sm">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-md mx-4 overflow-hidden border border-[#0D6979]/20">
        <div className="bg-[#0D6979] px-4 py-3 text-white">
          <div className="flex justify-between items-center">
            <div>
              <h3 className="text-base font-semibold">Add New Standalone</h3>
              <p className="text-[#a8d8de] text-xs">Select Standalone Number</p>
            </div>
            <button
              onClick={onClose}
              className="text-white hover:bg-white/20 rounded-lg p-1.5 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 space-y-4">
          <div className="space-y-2">
            <label className="text-xs font-medium text-gray-700">Standalone Number</label>
            <div className="flex items-center gap-2">
              <div className="flex-1 flex items-center justify-center bg-gray-50 border border-gray-200 rounded-lg px-4 py-2">
                <span className="font-semibold text-gray-900">Standalone {validStandaloneNumber}</span>
              </div>
              <div className="flex flex-col">
                <button
                  onClick={incrementCounter}
                  disabled={!availableNumbers.length || availableNumbers.indexOf(validStandaloneNumber) >= availableNumbers.length - 1}
                  className="p-1 text-gray-600 hover:bg-gray-100 rounded disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <ChevronUp className="w-4 h-4" />
                </button>
                <button
                  onClick={decrementCounter}
                  disabled={!availableNumbers.length || availableNumbers.indexOf(validStandaloneNumber) <= 0}
                  className="p-1 text-gray-600 hover:bg-gray-100 rounded disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-medium text-gray-700">Location Name (Optional)</label>
            <input
              type="text"
              value={locationName}
              onChange={(e) => setLocationName(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-[#0D6979] focus:border-[#0D6979]"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-2">
              <label className="text-xs font-medium text-gray-700">Latitude (Optional)</label>
              <input
                type="number"
                step="any"
                value={latitude}
                onChange={(e) => setLatitude(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-[#0D6979] focus:border-[#0D6979]"
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-medium text-gray-700">Longitude (Optional)</label>
              <input
                type="number"
                step="any"
                value={longitude}
                onChange={(e) => setLongitude(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-[#0D6979] focus:border-[#0D6979]"
              />
            </div>
          </div>

          <div className="flex gap-2 pt-2">
            <button
              onClick={onClose}
              className="flex-1 px-3 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors text-sm font-medium text-gray-700"
            >
              Cancel
            </button>
            <button
              onClick={handleAdd}
              className="flex-1 px-3 py-2 bg-[#0D6979] text-white rounded-lg hover:bg-[#0a5460] transition-colors text-sm font-medium shadow-sm"
            >
              Add Standalone
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
