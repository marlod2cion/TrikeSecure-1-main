import { useRef } from 'react';
import '../styles/BottomSheet.css';

export default function BottomSheet({ id, children, collapsed, setCollapsed, labels, hidden = false }) {
  const sheetRef = useRef(null);
  const gestureRef = useRef(null);

  function onPointerDown(e) {
    if (!e.isPrimary || e.button !== 0) return;
    const transform = getComputedStyle(sheetRef.current).transform;
    gestureRef.current = { y: e.clientY, offset: transform === 'none' ? 0 : new DOMMatrix(transform).m42, dragged: false };
    sheetRef.current.style.transition = 'none';
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onPointerMove(e) {
    const gesture = gestureRef.current;
    if (!gesture || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const delta = e.clientY - gesture.y;
    if (Math.abs(delta) > 8) gesture.dragged = true;
    if (!gesture.dragged) return;
    const maxOffset = sheetRef.current.offsetHeight - e.currentTarget.offsetHeight;
    const offset = Math.max(0, Math.min(maxOffset, gesture.offset + delta));
    sheetRef.current.style.transform = `translateY(${offset}px)`;
  }

  function onPointerEnd(e) {
    const gesture = gestureRef.current;
    if (!gesture || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    sheetRef.current.style.transition = '';
    sheetRef.current.style.transform = '';
    if (gesture.dragged && e.type === 'pointerup' && Math.abs(e.clientY - gesture.y) >= 32) {
      setCollapsed(e.clientY > gesture.y);
    }
  }

  const contentId = id + '-sheet-content';

  return (
    <div id={id + '-sheet'} className={collapsed ? 'sheet-wrapper sheet-collapsed' : 'sheet-wrapper'} ref={sheetRef} hidden={hidden}>
      <button
        type="button"
        className="drag-handle"
        aria-expanded={!collapsed}
        aria-controls={contentId}
        aria-label={collapsed ? labels.expand : labels.collapse}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onClick={(e) => {
          if (e.detail === 0 || !gestureRef.current?.dragged) setCollapsed((value) => !value);
          gestureRef.current = null;
        }}
      >
        <span className="w-14 h-1.5 bg-gray-300 rounded-full" aria-hidden="true" />
      </button>
      <div id={contentId} className="sheet-content hide-scrollbar" inert={collapsed}>
        {children}
      </div>
    </div>
  );
}
