// src/layouts/AuthLayout.tsx
import { Outlet } from "react-router-dom";
import { Toaster } from "sonner";

export default function AuthLayout() {
  return (
    <div className="min-h-screen bg-bg-canvas">
      <Toaster position="top-right" closeButton />
      <Outlet />
    </div>
  );
}
