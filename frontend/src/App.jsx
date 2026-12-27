import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import ToastStack, { useToasts } from './components/ToastStack.jsx';
import HomePage from './pages/HomePage.jsx';
import RoomPage from './pages/RoomPage.jsx';
import AdminPage from './pages/AdminPage.jsx';

export default function App() {
  const location = useLocation();
  const { toasts, show, dismiss } = useToasts();

  return (
    <>
      <div className="aurora-bg" aria-hidden="true">
        <span className="aurora-orb one" />
        <span className="aurora-orb two" />
      </div>
      <Routes>
        <Route path="/" element={<HomePage showToast={show} />} />
        <Route
          path="/room/:roomCode"
          element={<RoomPage key={location.pathname} showToast={show} />}
        />
        <Route path="/admin" element={<AdminPage showToast={show} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </>
  );
}
