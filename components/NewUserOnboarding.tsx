import React, { useState, useRef, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface OnboardingProfile {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  hometown: string;
  gender: string;
  photoUrl: string;
  password: string;
}

interface NewUserOnboardingProps {
  onComplete: (profile: OnboardingProfile) => void;
  onDismiss: () => void;
  prefillEmail?: string;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const STEPS = [
  { id: 1, title: "What's your name?",      subtitle: 'How should we introduce you?' },
  { id: 2, title: 'Contact Info',            subtitle: 'So your Wingman can reach you.' },
  { id: 3, title: 'Where are you from?',    subtitle: 'Your city & identity.' },
  { id: 4, title: 'Your Photo',             subtitle: 'Put a face to the name.' },
  { id: 5, title: 'Create a Password',      subtitle: 'Secure your account for next time.' },
] as const;

const GENDERS = ['Man', 'Woman'];

function fileToDataURL(file: File): Promise<string> {
  return new Promise((res, rej) => {
    const reader = new FileReader();
    reader.onload = () => res(reader.result as string);
    reader.onerror = rej;
    reader.readAsDataURL(file);
  });
}

// ─── Progress Bar ─────────────────────────────────────────────────────────────

const ProgressDots: React.FC<{ step: number; total: number }> = ({ step, total }) => (
  <div className="flex items-center gap-2 mb-6">
    {Array.from({ length: total }).map((_, i) => (
      <div
        key={i}
        className="h-1 flex-1 rounded-full transition-all duration-500"
        style={{
          background: i < step
            ? 'linear-gradient(90deg,#E040FB,#7B61FF)'
            : 'rgba(255,255,255,0.12)',
        }}
      />
    ))}
  </div>
);

// ─── Field ───────────────────────────────────────────────────────────────────

const Field: React.FC<{
  label: string;
  error?: string;
  children: React.ReactNode;
}> = ({ label, error, children }) => (
  <div>
    <label className="block text-[11px] font-semibold text-gray-500 uppercase tracking-wider mb-1.5">
      {label} <span style={{ color: '#E040FB' }}>*</span>
    </label>
    {children}
    {error && <p className="text-[10px] text-red-400 mt-1">{error}</p>}
  </div>
);

const Input: React.FC<React.InputHTMLAttributes<HTMLInputElement> & { hasError?: boolean }> = ({
  hasError, ...props
}) => (
  <input
    {...props}
    className="w-full rounded-xl px-4 py-3 text-sm text-white placeholder-gray-600 outline-none transition-all"
    style={{
      background: 'rgba(255,255,255,0.06)',
      border: `1px solid ${hasError ? 'rgba(239,68,68,0.6)' : 'rgba(255,255,255,0.1)'}`,
    }}
  />
);

// ─── Photo Crop Editor ────────────────────────────────────────────────────────

const SIZE   = typeof window !== 'undefined' && window.innerWidth < 400 ? 220 : 264;
const OUTPUT = 512;

const PhotoCropEditor: React.FC<{
  src: string;
  onConfirm: (dataUrl: string) => void;
  onReplace: () => void;
}> = ({ src, onConfirm, onReplace }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef    = useRef<HTMLImageElement | null>(null);

  const [zoom,    setZoom]    = useState(1);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);
  const [rotate,  setRotate]  = useState(0);
  const [loaded,  setLoaded]  = useState(false);

  // Keep a ref to zoom so touch handlers always see the latest value
  const zoomRef = useRef(zoom);
  useEffect(() => { zoomRef.current = zoom; }, [zoom]);

  // drag state
  const dragging      = useRef(false);
  const dragStart     = useRef({ x: 0, y: 0 });
  const offsetSnap    = useRef({ x: 0, y: 0 });
  // touch state
  const lastTouch     = useRef<{ x: number; y: number } | null>(null);
  const lastPinchDist = useRef<number | null>(null);  // two-finger pinch

  // ── Load image ──────────────────────────────────────────────────
  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      const rads = (rotate * Math.PI) / 180;
      const cos  = Math.abs(Math.cos(rads));
      const sin  = Math.abs(Math.sin(rads));
      const rotW = img.naturalWidth * cos + img.naturalHeight * sin;
      const rotH = img.naturalWidth * sin + img.naturalHeight * cos;
      const fit  = Math.max(SIZE / rotW, SIZE / rotH);
      setZoom(fit);
      zoomRef.current = fit;
      setOffsetX(0);
      setOffsetY(0);
      setLoaded(true);
    };
    img.crossOrigin = 'anonymous';
    img.src = src;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  // ── Draw canvas (DPR-aware for crisp retina rendering) ──────────
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const img    = imgRef.current;
    if (!canvas || !img || !loaded) return;

    const dpr = window.devicePixelRatio || 1;
    const r   = SIZE / 2;

    // Scale internal pixel buffer to device resolution
    canvas.width  = SIZE * dpr;
    canvas.height = SIZE * dpr;

    const ctx = canvas.getContext('2d')!;
    // Reset transform to DPR scale so all drawing uses CSS coords
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, SIZE, SIZE);

    // clip to circle
    ctx.save();
    ctx.beginPath();
    ctx.arc(r, r, r, 0, Math.PI * 2);
    ctx.clip();

    ctx.translate(r + offsetX, r + offsetY);
    ctx.rotate((rotate * Math.PI) / 180);
    ctx.scale(zoom, zoom);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    ctx.restore();

    // circle border
    ctx.beginPath();
    ctx.arc(r, r, r - 1, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(224,64,251,0.7)';
    ctx.lineWidth   = 2.5;
    ctx.stroke();

    // guide lines
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth   = 1;
    ctx.beginPath();
    ctx.moveTo(r, 4);    ctx.lineTo(r, SIZE - 4);
    ctx.moveTo(4, r);    ctx.lineTo(SIZE - 4, r);
    ctx.stroke();
  }, [zoom, offsetX, offsetY, rotate, loaded]);

  useEffect(() => { draw(); }, [draw]);

  // ── Mouse drag ──────────────────────────────────────────────────
  const onMouseDown = (e: React.MouseEvent) => {
    dragging.current   = true;
    dragStart.current  = { x: e.clientX, y: e.clientY };
    offsetSnap.current = { x: offsetX, y: offsetY };
  };
  const onMouseMove = useCallback((e: MouseEvent) => {
    if (!dragging.current) return;
    setOffsetX(offsetSnap.current.x + e.clientX - dragStart.current.x);
    setOffsetY(offsetSnap.current.y + e.clientY - dragStart.current.y);
  }, []);
  const onMouseUp = useCallback(() => { dragging.current = false; }, []);

  // ── Touch: single-finger pan + two-finger pinch-to-zoom ─────────
  const onTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      lastTouch.current      = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      offsetSnap.current     = { x: offsetX, y: offsetY };
      dragging.current       = true;
      lastPinchDist.current  = null;
    } else if (e.touches.length === 2) {
      // Start of a pinch gesture — record initial finger distance
      dragging.current = false;
      const dx = e.touches[1].clientX - e.touches[0].clientX;
      const dy = e.touches[1].clientY - e.touches[0].clientY;
      lastPinchDist.current = Math.sqrt(dx * dx + dy * dy);
    }
  };

  const onTouchMove = useCallback((e: TouchEvent) => {
    e.preventDefault(); // prevent page scroll while interacting with crop
    if (e.touches.length === 2 && lastPinchDist.current !== null) {
      // ── Pinch-to-zoom ──
      const dx   = e.touches[1].clientX - e.touches[0].clientX;
      const dy   = e.touches[1].clientY - e.touches[0].clientY;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const scale = dist / lastPinchDist.current;
      setZoom(z => Math.min(5, Math.max(0.3, z * scale)));
      lastPinchDist.current = dist;
    } else if (e.touches.length === 1 && dragging.current && lastTouch.current) {
      // ── Single-finger pan ──
      const dx = e.touches[0].clientX - lastTouch.current.x;
      const dy = e.touches[0].clientY - lastTouch.current.y;
      lastTouch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      setOffsetX(x => x + dx);
      setOffsetY(y => y + dy);
    }
  }, []);

  const onTouchEnd = useCallback(() => {
    dragging.current      = false;
    lastPinchDist.current = null;
  }, []);

  // ── Scroll wheel zoom ────────────────────────────────────────────
  const onWheel = useCallback((e: WheelEvent) => {
    e.preventDefault();
    setZoom(z => Math.min(5, Math.max(0.3, z - e.deltaY * 0.002)));
  }, []);

  // Attach non-passive listeners directly on canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup',  onMouseUp);
    canvas.addEventListener('wheel',     onWheel,     { passive: false });
    canvas.addEventListener('touchmove', onTouchMove, { passive: false });
    canvas.addEventListener('touchend',  onTouchEnd);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup',  onMouseUp);
      canvas.removeEventListener('wheel',     onWheel);
      canvas.removeEventListener('touchmove', onTouchMove);
      canvas.removeEventListener('touchend',  onTouchEnd);
    };
  }, [onMouseMove, onMouseUp, onWheel, onTouchMove, onTouchEnd]);

  // ── Export final crop ────────────────────────────────────────────
  const handleConfirm = () => {
    const img = imgRef.current;
    if (!img) return;
    const out    = document.createElement('canvas');
    out.width    = OUTPUT;
    out.height   = OUTPUT;
    const ctx    = out.getContext('2d')!;
    const r      = OUTPUT / 2;
    const scale  = OUTPUT / SIZE;

    ctx.save();
    ctx.beginPath();
    ctx.arc(r, r, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.translate(r + offsetX * scale, r + offsetY * scale);
    ctx.rotate((rotate * Math.PI) / 180);
    ctx.scale(zoom * scale, zoom * scale);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    ctx.restore();
    onConfirm(out.toDataURL('image/jpeg', 0.88));
  };

  const handleRotate = () => setRotate(r => (r + 90) % 360);
  const handleCenter = () => { setOffsetX(0); setOffsetY(0); };
  const handleFit    = () => {
    const img = imgRef.current; if (!img) return;
    const rads = (rotate * Math.PI) / 180;
    const cos  = Math.abs(Math.cos(rads));
    const sin  = Math.abs(Math.sin(rads));
    const rotW = img.naturalWidth * cos + img.naturalHeight * sin;
    const rotH = img.naturalWidth * sin + img.naturalHeight * cos;
    setZoom(Math.max(SIZE / rotW, SIZE / rotH));
    setOffsetX(0); setOffsetY(0);
  };
  const handleFill = () => {
    const img = imgRef.current; if (!img) return;
    const rads = (rotate * Math.PI) / 180;
    const cos  = Math.abs(Math.cos(rads));
    const sin  = Math.abs(Math.sin(rads));
    const rotW = img.naturalWidth * cos + img.naturalHeight * sin;
    const rotH = img.naturalWidth * sin + img.naturalHeight * cos;
    setZoom(Math.min(SIZE / rotW, SIZE / rotH) * 2.5);
    setOffsetX(0); setOffsetY(0);
  };

  return (
    <div className="flex flex-col items-center gap-3">
      <p className="text-[11px] text-gray-500 text-center">
        Drag to reposition · Pinch or scroll to zoom
      </p>

      {/* Canvas — CSS width/height fixed at SIZE so DPR upscaling doesn't affect layout */}
      <canvas
        ref={canvasRef}
        style={{
          width:       SIZE + 'px',
          height:      SIZE + 'px',
          cursor:      'grab',
          borderRadius:'50%',
          touchAction: 'none',   // prevents page scroll on touch
          userSelect:  'none',
          display:     'block',
        }}
        onMouseDown={onMouseDown}
        onTouchStart={onTouchStart}
      />

      {/* Zoom slider */}
      <div className="w-full flex items-center gap-3 px-1">
        <span className="text-gray-600 text-xs">−</span>
        <input
          type="range"
          min={0.3}
          max={5}
          step={0.01}
          value={zoom}
          onChange={e => setZoom(Number(e.target.value))}
          className="flex-1 h-1 rounded-full appearance-none cursor-pointer"
          style={{ accentColor: '#E040FB' }}
        />
        <span className="text-gray-600 text-xs">+</span>
      </div>

      {/* Action buttons */}
      <div className="grid grid-cols-4 gap-1.5 w-full">
        {[
          { label: '↺ Rotate', action: handleRotate },
          { label: '⊙ Center', action: handleCenter },
          { label: '⤢ Fit',    action: handleFit    },
          { label: '⊡ Fill',   action: handleFill   },
        ].map(({ label, action }) => (
          <button
            key={label}
            type="button"
            onClick={action}
            className="py-2.5 rounded-lg text-[10px] font-bold transition-colors active:scale-95"
            style={{ background: 'rgba(255,255,255,0.07)', color: '#9CA3AF', border: '1px solid rgba(255,255,255,0.1)' }}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Confirm / change */}
      <div className="flex gap-2 w-full">
        <button
          type="button"
          onClick={onReplace}
          className="flex-1 py-3 rounded-xl text-sm font-semibold transition-all active:scale-[0.98]"
          style={{ background: 'rgba(255,255,255,0.05)', color: '#6B7280', border: '1px solid rgba(255,255,255,0.08)' }}
        >
          Change Photo
        </button>
        <button
          type="button"
          onClick={handleConfirm}
          className="flex-1 py-3 rounded-xl text-sm font-bold text-white transition-all active:scale-[0.98]"
          style={{ background: 'linear-gradient(135deg,#E040FB,#7B61FF)', boxShadow: '0 6px 18px rgba(224,64,251,0.3)' }}
        >
          Use This Photo ✓
        </button>
      </div>
    </div>
  );
};

// ─── Main Component ───────────────────────────────────────────────────────────

export const NewUserOnboarding: React.FC<NewUserOnboardingProps> = ({
  onComplete,
  onDismiss,
  prefillEmail = '',
}) => {
  const [step, setStep] = useState(1);
  const [firstName, setFirstName]   = useState('');
  const [lastName,  setLastName]    = useState('');
  const [email,     setEmail]       = useState(prefillEmail);
  const [phone,     setPhone]       = useState('');
  const [hometown,  setHometown]    = useState('');
  const [gender,    setGender]      = useState('');
  const [photoUrl,  setPhotoUrl]    = useState('');   // final exported crop
  const [rawPhotoUrl, setRawPhotoUrl] = useState(''); // original upload
  const [errors,    setErrors]      = useState<Record<string, string>>({});
  const [photoLoading, setPhotoLoading] = useState(false);
  const [password,    setPassword]    = useState('');
  const [confirmPw,   setConfirmPw]   = useState('');
  const [showPw,      setShowPw]      = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showWelcome,  setShowWelcome]  = useState(false); // shown after step 5 completes
  const fileRef = useRef<HTMLInputElement>(null);

  const clearErr = (k: string) => setErrors(p => { const n = { ...p }; delete n[k]; return n; });

  // ─── Validation per step ────────────────────────────────────────

  const validateStep = (): boolean => {
    const e: Record<string, string> = {};
    if (step === 1) {
      if (!firstName.trim()) e.firstName = 'First name is required.';
      if (!lastName.trim())  e.lastName  = 'Last name is required.';
    }
    if (step === 2) {
      if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        e.email = 'A valid email is required.';
      if (!phone.trim() || phone.replace(/\D/g, '').length < 7)
        e.phone = 'A valid phone number is required.';
    }
    if (step === 3) {
      if (!hometown.trim()) e.hometown = 'Hometown is required.';
      if (!gender)          e.gender   = 'Please select your gender.';
    }
    if (step === 4) {
      if (!photoUrl) e.photo = 'Please upload a profile photo.';
    }
    if (step === 5) {
      if (password.length < 8)        e.password  = 'Password must be at least 8 characters.';
      if (password !== confirmPw)      e.confirmPw = 'Passwords do not match.';
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const next = async () => {
    if (!validateStep()) return;
    if (step < STEPS.length) { setStep(s => s + 1); return; }

    // Final step — create the Supabase Auth account (already email-confirmed,
    // server-side) so the user can log in now and on any future visit, then
    // sign in to establish a session. Supabase Auth is the only account store;
    // failures surface instead of stranding the user with a fake welcome.
    const normalizedEmail = email.trim().toLowerCase();
    setIsSubmitting(true);
    try {
      let res: Response;
      try {
        res = await fetch('/.netlify/functions/register-auth-user', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: normalizedEmail, password, firstName, lastName, phone, hometown, gender }),
        });
      } catch {
        // Network failure (offline, CORS, server unreachable).
        setErrors({ email: 'Could not reach the server. Check your connection and try again.' });
        return;
      }

      if (res.status === 409) {
        setErrors({ email: 'This email is already registered. Try logging in instead.' });
        setStep(2);
        return;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({} as any));
        setErrors({ email: data?.error && data.error !== 'already_registered' ? data.error : 'Could not create your account. Please try again.' });
        return;
      }

      // Establish a real Supabase session so the app is truly authenticated and
      // register-profile (called by the parent on complete) carries a token.
      try {
        await supabase.auth.signInWithPassword({ email: normalizedEmail, password });
      } catch (signInErr) {
        console.warn('[Wingman] post-signup sign-in failed (non-fatal):', signInErr);
      }

      // Show welcome screen before handing off
      setShowWelcome(true);
    } finally {
      setIsSubmitting(false);
    }
  };

  const back = () => { setErrors({}); setStep(s => Math.max(1, s - 1)); };

  // ─── Photo upload ────────────────────────────────────────────────

  const handlePhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoLoading(true);
    try {
      const url = await fileToDataURL(file);
      setRawPhotoUrl(url);
      setPhotoUrl(''); // reset confirmed crop when new file is picked
      clearErr('photo');
    } catch {
      setErrors(p => ({ ...p, photo: 'Could not load image. Try again.' }));
    }
    setPhotoLoading(false);
  };

  const handleCropConfirm = (croppedDataUrl: string) => {
    setPhotoUrl(croppedDataUrl);
    clearErr('photo');
  };

  // ─── Step content ────────────────────────────────────────────────

  const renderStep = () => {
    switch (step) {
      case 1:
        return (
          <div className="space-y-4">
            <Field label="First Name" error={errors.firstName}>
              <Input
                value={firstName}
                onChange={e => { setFirstName(e.target.value); clearErr('firstName'); }}
                placeholder="John"
                autoFocus
                hasError={!!errors.firstName}
              />
            </Field>
            <Field label="Last Name" error={errors.lastName}>
              <Input
                value={lastName}
                onChange={e => { setLastName(e.target.value); clearErr('lastName'); }}
                placeholder="Doe"
                hasError={!!errors.lastName}
              />
            </Field>
          </div>
        );

      case 2:
        return (
          <div className="space-y-4">
            <Field label="Email Address" error={errors.email}>
              <Input
                type="email"
                value={email}
                onChange={e => { setEmail(e.target.value); clearErr('email'); }}
                placeholder="you@example.com"
                hasError={!!errors.email}
              />
            </Field>
            <Field label="Phone Number" error={errors.phone}>
              <Input
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={phone}
                onChange={e => { setPhone(e.target.value); clearErr('phone'); }}
                onFocus={e => setTimeout(() => e.target.scrollIntoView({ behavior: 'smooth', block: 'center' }), 300)}
                placeholder="+1 (305) 000-0000"
                hasError={!!errors.phone}
              />
            </Field>
          </div>
        );

      case 3:
        return (
          <div className="space-y-4">
            <Field label="Hometown / City" error={errors.hometown}>
              <Input
                value={hometown}
                onChange={e => { setHometown(e.target.value); clearErr('hometown'); }}
                placeholder="Miami, FL"
                hasError={!!errors.hometown}
              />
            </Field>
            <Field label="Gender" error={errors.gender}>
              <div className="grid grid-cols-2 gap-2">
                {GENDERS.map(g => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => { setGender(g); clearErr('gender'); }}
                    className="py-2.5 rounded-xl text-sm font-semibold transition-all"
                    style={gender === g
                      ? { background: 'linear-gradient(135deg,#E040FB,#7B61FF)', color: '#fff' }
                      : { background: 'rgba(255,255,255,0.06)', color: '#9CA3AF', border: '1px solid rgba(255,255,255,0.1)' }
                    }
                  >
                    {g}
                  </button>
                ))}
              </div>
              {errors.gender && <p className="text-[10px] text-red-400 mt-1">{errors.gender}</p>}
            </Field>
          </div>
        );

      case 4:
        return (
          <div className="space-y-3">
            {/* No image yet — show upload prompt */}
            {!rawPhotoUrl && (
              <div className="flex flex-col items-center gap-4 py-2">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="w-32 h-32 rounded-full flex flex-col items-center justify-center transition-all"
                  style={{
                    background: 'rgba(255,255,255,0.05)',
                    border: errors.photo ? '2px dashed rgba(239,68,68,0.5)' : '2px dashed rgba(255,255,255,0.15)',
                  }}
                >
                  {photoLoading
                    ? <div className="w-7 h-7 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    : <><div className="text-4xl mb-1">📷</div><p className="text-[10px] text-gray-500">Tap to upload</p></>}
                </button>
                <p className="text-[11px] text-gray-500">JPG, PNG — max 5MB</p>
                {errors.photo && <p className="text-[10px] text-red-400">{errors.photo}</p>}
              </div>
            )}

            {/* Crop editor — shown when image is loaded but not yet confirmed */}
            {rawPhotoUrl && !photoUrl && (
              <PhotoCropEditor
                src={rawPhotoUrl}
                onConfirm={handleCropConfirm}
                onReplace={() => { setRawPhotoUrl(''); setTimeout(() => fileRef.current?.click(), 50); }}
              />
            )}

            {/* Confirmed preview — show after crop is accepted */}
            {photoUrl && (
              <div className="flex flex-col items-center gap-3">
                <div
                  className="w-28 h-28 rounded-full overflow-hidden"
                  style={{ border: '3px solid rgba(224,64,251,0.6)', boxShadow: '0 0 20px rgba(224,64,251,0.3)' }}
                >
                  <img src={photoUrl} alt="Profile" className="w-full h-full object-cover" />
                </div>
                <p className="text-xs font-semibold text-green-400">✓ Photo confirmed</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => { setPhotoUrl(''); }}
                    className="text-[11px] font-semibold px-3 py-1.5 rounded-lg transition-colors"
                    style={{ background: 'rgba(255,255,255,0.06)', color: '#9CA3AF', border: '1px solid rgba(255,255,255,0.1)' }}
                  >
                    ← Re-crop
                  </button>
                  <button
                    type="button"
                    onClick={() => { setPhotoUrl(''); setRawPhotoUrl(''); setTimeout(() => fileRef.current?.click(), 50); }}
                    className="text-[11px] font-semibold px-3 py-1.5 rounded-lg transition-colors"
                    style={{ background: 'rgba(255,255,255,0.06)', color: '#9CA3AF', border: '1px solid rgba(255,255,255,0.1)' }}
                  >
                    Change Photo
                  </button>
                </div>
                {errors.photo && <p className="text-[10px] text-red-400">{errors.photo}</p>}
              </div>
            )}

            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handlePhoto}
            />
          </div>
        );

      case 5: {
        const pwStrength = password.length === 0 ? 0
          : password.length < 8 ? 1
          : /[A-Z]/.test(password) && /[0-9]/.test(password) ? 3 : 2;
        const strengthLabel = ['', 'Weak', 'Good', 'Strong'];
        const strengthColor = ['', '#EF4444', '#F59E0B', '#22C55E'];
        return (
          <div className="space-y-4">
            <Field label="Password" error={errors.password}>
              <div className="relative">
                <Input
                  type={showPw ? 'text' : 'password'}
                  value={password}
                  onChange={e => { setPassword(e.target.value); clearErr('password'); clearErr('confirmPw'); }}
                  placeholder="Min. 8 characters"
                  hasError={!!errors.password}
                />
                <button
                  type="button"
                  onClick={() => setShowPw(v => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300"
                >
                  {showPw ? '🙈' : '👁'}
                </button>
              </div>
              {/* Strength indicator */}
              {password.length > 0 && (
                <div className="mt-2 flex items-center gap-2">
                  <div className="flex gap-1 flex-1">
                    {[1,2,3].map(i => (
                      <div key={i} className="h-1 flex-1 rounded-full transition-all"
                        style={{ background: i <= pwStrength ? strengthColor[pwStrength] : 'rgba(255,255,255,0.1)' }}
                      />
                    ))}
                  </div>
                  <span className="text-[10px] font-semibold" style={{ color: strengthColor[pwStrength] }}>
                    {strengthLabel[pwStrength]}
                  </span>
                </div>
              )}
            </Field>
            <Field label="Confirm Password" error={errors.confirmPw}>
              <div className="relative">
                <Input
                  type={showConfirm ? 'text' : 'password'}
                  value={confirmPw}
                  onChange={e => { setConfirmPw(e.target.value); clearErr('confirmPw'); }}
                  placeholder="Repeat your password"
                  hasError={!!errors.confirmPw}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm(v => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300"
                >
                  {showConfirm ? '🙈' : '👁'}
                </button>
              </div>
            </Field>
            <p className="text-[10px] text-gray-600 leading-relaxed">
              This password will let you log back in without a passcode next time.
            </p>
          </div>
        );
      }

      default:
        return null;
    }
  };

  const currentStep = STEPS[step - 1];

  // Lock background scroll while the modal is mounted
  // Use overflow:hidden on html/body instead of position:fixed to avoid
  // iOS keyboard chaos (position:fixed fights with the soft keyboard).
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prevHtml = html.style.overflow;
    const prevBody = body.style.overflow;
    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    return () => {
      html.style.overflow = prevHtml;
      body.style.overflow = prevBody;
    };
  }, []);

  // ── Welcome Screen (shown after successful account creation) ────────────
  if (showWelcome) {
    return (
      <div
        className="fixed inset-0 z-[300] flex items-center justify-center p-4"
        data-modal-backdrop
        style={{ background: 'rgba(0,0,0,0.92)', backdropFilter: 'blur(16px)' }}
      >
        <div
          className="w-full max-w-md rounded-3xl flex flex-col items-center text-center px-8 py-12"
          style={{
            background: '#111',
            border: '1px solid rgba(255,255,255,0.1)',
            boxShadow: '0 -16px 64px rgba(0,0,0,0.9)',
          }}
        >
          {/* Animated checkmark */}
          <div
            className="w-20 h-20 rounded-full flex items-center justify-center mb-6"
            style={{
              background: 'linear-gradient(135deg, rgba(224,64,251,0.2), rgba(123,97,255,0.2))',
              border: '2px solid rgba(224,64,251,0.4)',
              boxShadow: '0 0 40px rgba(224,64,251,0.25)',
            }}
          >
            <svg className="w-10 h-10" viewBox="0 0 40 40" fill="none">
              <path
                d="M8 20l8 8 16-16"
                stroke="url(#wg)"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <defs>
                <linearGradient id="wg" x1="8" y1="20" x2="32" y2="20">
                  <stop stopColor="#E040FB" />
                  <stop offset="1" stopColor="#00D4FF" />
                </linearGradient>
              </defs>
            </svg>
          </div>

          {/* Wordmark */}
          <p
            className="text-[10px] font-black tracking-[0.35em] text-gray-500 uppercase mb-3"
          >
            WINGMAN · MIAMI
          </p>

          {/* Headline */}
          <h1
            className="text-3xl font-black text-white mb-3"
            style={{ fontFamily: "'Space Grotesk', sans-serif", lineHeight: 1.15 }}
          >
            Welcome,<br />{firstName}.
          </h1>

          {/* Body copy */}
          <p className="text-sm text-gray-400 leading-relaxed mb-2 max-w-xs">
            Your profile is live. You now have full access to exclusive Wingman
            experiences in Miami.
          </p>
          <p className="text-[11px] text-gray-600 mb-8">
            A confirmation email has been sent to{' '}
            <span className="text-gray-400 font-semibold">{email}</span>.
          </p>

          {/* Divider detail */}
          <div
            className="w-16 h-px mb-8"
            style={{ background: 'linear-gradient(90deg, transparent, rgba(224,64,251,0.5), transparent)' }}
          />

          {/* CTA */}
          <button
            onClick={() => onComplete({ firstName, lastName, email, phone, hometown, gender, photoUrl, password })}
            className="w-full py-4 rounded-2xl font-black text-white text-base transition-all active:scale-[0.98] hover:opacity-90"
            style={{
              background: 'linear-gradient(135deg, #E040FB, #7B61FF, #00D4FF)',
              boxShadow: '0 8px 32px rgba(224,64,251,0.35)',
            }}
          >
            Enter Wingman →
          </button>

          <p className="text-[10px] text-gray-700 mt-4">
            Use your email and password to log in next time.
          </p>
        </div>
      </div>
    );
  }

  return (
    // Backdrop — bottom sheet on mobile, centered on sm+
    <div
      className="fixed inset-0 z-[300] flex items-end sm:items-center sm:p-4"
      data-modal-backdrop
      style={{ background: 'rgba(0,0,0,0.88)', backdropFilter: 'blur(12px)' }}
      // Tap outside = dismiss
      onPointerDown={e => { if (e.target === e.currentTarget) onDismiss(); }}
    >
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl flex flex-col"
        style={{
          background: '#111',
          border: '1px solid rgba(255,255,255,0.1)',
          boxShadow: '0 -16px 64px rgba(0,0,0,0.9)',
          // dvh shrinks when iOS keyboard opens — sheet naturally slides up
          maxHeight: 'min(92dvh, 92vh)',
          paddingBottom: 'env(safe-area-inset-bottom)',
        }}
      >
        {/* Header */}
        <div className="flex items-start justify-between px-6 pt-6 pb-2">
          <div>
            <p className="text-[10px] font-bold text-gray-600 uppercase tracking-widest mb-1">
              Step {step} of {STEPS.length}
            </p>
            <h2
              className="text-xl font-black text-white leading-tight"
              style={{ fontFamily: "'Space Grotesk', sans-serif" }}
            >
              {currentStep.title}
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">{currentStep.subtitle}</p>
          </div>
          {/* Small close — accessible but not visually prominent */}
          <button
            onClick={onDismiss}
            className="text-gray-700 hover:text-gray-400 transition-colors text-xs mt-1 px-1"
            aria-label="Dismiss"
          >
            ✕
          </button>
        </div>

        {/* Progress */}
        <div className="px-6">
          <ProgressDots step={step} total={STEPS.length} />
        </div>

        {/* Content */}
        <div className="px-6 pb-4 flex-1 overflow-y-auto">
          {renderStep()}
        </div>

        {/* Footer */}
        <div
          className="px-6 pb-6 pt-4 flex flex-col gap-3 flex-shrink-0"
          style={{ borderTop: '1px solid rgba(255,255,255,0.07)', background: '#111' }}
        >
          <div className="flex gap-3">
            {step > 1 && (
              <button
                onClick={back}
                className="flex-1 py-3 rounded-xl text-sm font-semibold text-gray-400 transition-all"
                style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)' }}
              >
                ← Back
              </button>
            )}
            <button
              onClick={next}
              disabled={isSubmitting}
              className="flex-1 py-3 rounded-xl text-sm font-bold text-white transition-all active:scale-[0.98] disabled:opacity-60"
              style={{ background: 'linear-gradient(135deg,#E040FB,#7B61FF,#00D4FF)', boxShadow: '0 8px 24px rgba(224,64,251,0.3)' }}
            >
              {isSubmitting
                ? 'Creating account…'
                : step === STEPS.length ? '✓ Complete Profile' : 'Continue →'}
            </button>
          </div>

          {/* Skip option */}
          <button
            onClick={onDismiss}
            className="w-full text-center text-[11px] text-gray-600 hover:text-gray-400 transition-colors py-1"
          >
            Skip for now — complete your profile later to book experiences
          </button>
        </div>
      </div>
    </div>
  );
};

// ─── Profile Gate Banner ──────────────────────────────────────────────────────
// Shows inline when user tries to pay without a complete profile.

export const ProfileGateBanner: React.FC<{ onSetupProfile: () => void }> = ({ onSetupProfile }) => (
  <div
    className="rounded-2xl p-4 flex items-start gap-3"
    style={{ background: 'rgba(224,64,251,0.08)', border: '1px solid rgba(224,64,251,0.3)' }}
  >
    <span className="text-xl flex-shrink-0">🔒</span>
    <div className="flex-1">
      <p className="text-sm font-bold text-white mb-0.5">Profile Required to Pay</p>
      <p className="text-xs text-gray-400 leading-relaxed">
        Complete your profile before confirming a reservation. It only takes 2 minutes.
      </p>
    </div>
    <button
      onClick={onSetupProfile}
      className="flex-shrink-0 text-[11px] font-bold rounded-full px-3 py-1.5 text-white transition-all"
      style={{ background: 'linear-gradient(135deg,#E040FB,#7B61FF)' }}
    >
      Setup →
    </button>
  </div>
);

// ─── Utility: check if passcode-user profile is complete ─────────────────────

export const ONBOARDING_KEY = 'wm_onboarding_complete';

// Session-storage key set when user dismisses the onboarding modal without
// completing it — prevents the modal from reappearing during the same browser
// session while still leaving onboarding available on the next visit.
export const ONBOARDING_DISMISSED_KEY = 'wm_onboarding_dismissed_session';

export function isOnboardingComplete(): boolean {
  try { return localStorage.getItem(ONBOARDING_KEY) === 'true'; }
  catch { return false; }
}

export function markOnboardingComplete(): void {
  try { localStorage.setItem(ONBOARDING_KEY, 'true'); }
  catch {}
}

// ─── Password storage — REMOVED ───────────────────────────────────────────────
// Passwords must NOT be stored in localStorage (plaintext, XSS-accessible).
// All authentication is handled exclusively via Supabase Auth.
// These stubs are kept for import compatibility — they are no-ops.
// TODO: Remove these exports and their imports after verifying no callers remain.

/** @deprecated Use Supabase Auth only. This is a safe no-op. */
export function saveUserPassword(_email: string, _password: string): void {
  // SECURITY: Intentional no-op. Passwords must never be stored in localStorage.
  // Also clear any previously stored passwords for this device on first call.
  try { localStorage.removeItem('wm_passwords'); } catch {}
}

/** @deprecated Use Supabase Auth only. Always returns false. */
export function verifyUserPassword(_email: string, _password: string): boolean {
  return false; // Never trust localStorage passwords
}

/** @deprecated Use Supabase Auth only. Always returns false. */
export function hasUserPassword(_email: string): boolean {
  return false; // Never trust localStorage passwords
}
