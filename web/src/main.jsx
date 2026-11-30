import React from "react";
import ReactDOM from "react-dom/client";
import { createBrowserRouter, Navigate, RouterProvider } from "react-router-dom";
import App from "./App.jsx";
import PlatformPage from "./pages/PlatformPage.jsx";
import ConnectPage from "./pages/ConnectPage.jsx";
import RunPage from "./pages/RunPage.jsx";
import DashboardPage from "./pages/DashboardPage.jsx";
import RunTracePage from "./pages/RunTracePage.jsx";
import SafetyPage from "./pages/SafetyPage.jsx";
import "./styles/global.css";

const router = createBrowserRouter([
  {
    element: <App />,
    children: [
      { path: "/", element: <PlatformPage /> },
      { path: "/connect/:platform", element: <ConnectPage /> },
      { path: "/run", element: <Navigate to="/dashboard" replace /> },
      { path: "/dashboard", element: <DashboardPage /> },
      { path: "/runs/:runId", element: <RunTracePage /> },
      { path: "/safety", element: <SafetyPage /> },
    ],
  },
]);

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <RouterProvider router={router} />
  </React.StrictMode>,
);
