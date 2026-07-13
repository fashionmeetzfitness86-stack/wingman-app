import React from 'react';
import { CloseIcon } from './icons/CloseIcon';
import { AppNotification } from '../types';

interface NotificationsPanelProps {
  isOpen: boolean;
  onClose: () => void;
  notifications: AppNotification[];
  onNavigate: (link: AppNotification['link']) => void;
}

export const NotificationsPanel: React.FC<NotificationsPanelProps> = ({ isOpen, onClose, notifications, onNavigate }) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-40" onClick={onClose} role="dialog" aria-modal="true">
      {/* Subtle backdrop overlay */}
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" />

      <div
        className="absolute top-20 right-4 md:right-8 w-80 max-w-[90vw] bg-[#0A0B0D]/95 backdrop-blur-xl border border-white/[0.08] rounded-xl shadow-[0_25px_60px_-15px_rgba(0,0,0,0.9)] overflow-hidden animate-fade-in-down"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex justify-between items-center px-4 py-3.5 border-b border-white/[0.06]">
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 shadow-[0_0_8px_#6366f1]" />
            <h3 className="text-[10px] font-black text-white tracking-[0.2em] uppercase">Notifications</h3>
          </div>
          <button 
            onClick={onClose} 
            className="w-7 h-7 rounded-lg flex items-center justify-center transition-all duration-200 text-gray-400 hover:text-white bg-white/[0.03] border border-white/[0.06] hover:bg-white/[0.08]" 
            aria-label="Close notifications"
          >
            <CloseIcon className="w-4 h-4" />
          </button>
        </div>

        {/* List / Content */}
        <div className="max-h-96 overflow-y-auto divide-y divide-white/[0.04] no-scrollbar">
          {notifications.map(notif => (
            <button
              key={notif.id}
              onClick={() => notif.link && onNavigate(notif.link)}
              className={`w-full text-left p-4 transition-all duration-200 relative flex items-start gap-3 ${
                notif.read ? 'opacity-50 hover:opacity-100' : 'bg-indigo-500/[0.01]'
              } ${notif.link ? 'hover:bg-white/[0.03]' : 'cursor-default'}`}
            >
              {/* Unread Indicator dot */}
              {!notif.read && (
                <span className="absolute top-4.5 left-2 w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-[0_0_6px_#22d3ee] animate-pulse" />
              )}
              
              <div className="flex-1 min-w-0 pl-1.5">
                <p className="text-white text-xs font-semibold leading-relaxed tracking-wide whitespace-pre-wrap">{notif.text}</p>
                <p className="text-white/40 text-[9px] font-medium uppercase tracking-wider mt-1">{notif.time}</p>
              </div>

              {notif.link && (
                <div className="flex-shrink-0 self-center text-white/20 hover:text-white/60 transition-colors">
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                  </svg>
                </div>
              )}
            </button>
          ))}

          {/* Empty State */}
          {notifications.length === 0 && (
            <div className="flex flex-col items-center justify-center py-12 px-6 text-center">
              <div className="w-12 h-12 rounded-full bg-white/[0.02] border border-white/[0.06] flex items-center justify-center mb-4 shadow-inner">
                <svg className="w-5 h-5 text-white/20" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0" />
                </svg>
              </div>
              <h4 className="text-[10px] font-black text-white/60 tracking-[0.2em] uppercase">All Caught Up</h4>
              <p className="text-white/30 text-[10px] font-medium tracking-wide mt-1.5">No new notifications at this time.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};