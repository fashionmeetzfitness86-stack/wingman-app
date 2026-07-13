import React, { useEffect } from 'react';
import { CheckCircleIcon } from './icons/CheckCircleIcon';
import { ExclamationCircleIcon } from './icons/ExclamationCircleIcon';
import { CloseIcon } from './icons/CloseIcon';

interface ToastNotificationProps {
  message: string;
  type: 'success' | 'error';
  onClose: () => void;
}

export const ToastNotification: React.FC<ToastNotificationProps> = ({ message, type, onClose }) => {
  useEffect(() => {
    const timer = setTimeout(() => {
      onClose();
    }, 3000);

    return () => clearTimeout(timer);
  }, [onClose]);

  const isSuccess = type === 'success';

  return (
    <>
      <style>{`
        @keyframes toast-progress {
          from { width: 100%; }
          to { width: 0%; }
        }
        @keyframes toast-slide-in {
          from {
            transform: translate(-50%, -20px);
            opacity: 0;
          }
          to {
            transform: translate(-50%, 0);
            opacity: 1;
          }
        }
      `}</style>
      <div
        role="alert"
        className={`fixed top-24 left-1/2 -translate-x-1/2 z-[101] pl-4 pr-3 py-3.5 rounded-xl flex items-center gap-3.5 shadow-[0_20px_50px_rgba(0,0,0,0.6)] bg-[#0D0E12]/95 border border-white/[0.08] backdrop-blur-md overflow-hidden min-w-[280px] max-w-[90vw]`}
        style={{
          animation: 'toast-slide-in 0.35s cubic-bezier(0.16, 1, 0.3, 1) forwards',
          borderLeft: isSuccess ? '4px solid #10b981' : '4px solid #f43f5e'
        }}
      >
        {/* Icon wrapper */}
        <div 
          className="flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center"
          style={{
            background: isSuccess ? 'rgba(16,185,129,0.06)' : 'rgba(244,63,94,0.06)',
            border: isSuccess ? '1px solid rgba(16,185,129,0.15)' : '1px solid rgba(244,63,94,0.15)'
          }}
        >
          {isSuccess ? (
            <CheckCircleIcon className="w-4.5 h-4.5 text-emerald-400" />
          ) : (
            <ExclamationCircleIcon className="w-4.5 h-4.5 text-rose-400" />
          )}
        </div>

        {/* Message */}
        <p className="text-white text-xs font-semibold tracking-wide pr-4 leading-normal flex-1">
          {message}
        </p>

        {/* Close Button */}
        <button 
          onClick={onClose} 
          className="w-7 h-7 rounded-lg flex items-center justify-center transition-all duration-200 text-gray-400 hover:text-white bg-white/[0.02] border border-white/[0.04] hover:bg-white/[0.06]" 
          aria-label="Close notification"
        >
          <CloseIcon className="w-3.5 h-3.5" />
        </button>

        {/* Dynamic visual progress line */}
        <div 
          className={`absolute bottom-0 left-0 h-[2.5px] ${isSuccess ? 'bg-emerald-500' : 'bg-rose-500'}`}
          style={{ animation: 'toast-progress 3000ms linear forwards' }}
        />
      </div>
    </>
  );
};

