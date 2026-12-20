import React from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { I18nProvider } from "./i18n";
import { ThemeProvider } from "./context/ThemeContext";
import { AuthProvider } from "./context/AuthContext";
import { AudioPlayerProvider } from "./context/AudioPlayerContext";
import { AppShell } from "./components/AppShell";
import { HomePage } from "./pages/HomePage";
import { SearchPage } from "./pages/SearchPage";
import { BookDetailPage } from "./pages/BookDetailPage";
import { AuthorPage } from "./pages/AuthorPage";
import { ReaderPage } from "./pages/ReaderPage";
import { LibraryPage, CollectionDetailPage } from "./pages/LibraryPage";
import { MyProfilePage, PublicProfilePage } from "./pages/ProfilePage";
import {
  LoginPage,
  RegisterPage,
  ForgotPasswordPage,
  ResetPasswordPage,
} from "./pages/AuthPages";
const StaffDashboardPage = React.lazy(() =>
  import("./pages/StaffDashboardPage").then(module => ({ default: module.StaffDashboardPage })),
);

export default function App() {
  return (
    <I18nProvider>
      <ThemeProvider>
        <AuthProvider>
          <AudioPlayerProvider>
            <BrowserRouter>
              <Routes>
                <Route element={<AppShell />}>
                  <Route path="/" element={<HomePage />} />
                  <Route path="/search" element={<SearchPage />} />
                  <Route path="/books/:id" element={<BookDetailPage />} />
                  <Route path="/authors/:id" element={<AuthorPage />} />
                  <Route path="/reader/:editionId" element={<ReaderPage />} />
                  <Route path="/library" element={<LibraryPage />} />
                  <Route path="/collections/:id" element={<CollectionDetailPage />} />
                  <Route path="/profile" element={<MyProfilePage />} />
                  <Route path="/profiles/:id" element={<PublicProfilePage />} />
                  <Route path="/login" element={<LoginPage />} />
                  <Route path="/register" element={<RegisterPage />} />
                  <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                  <Route path="/reset-password" element={<ResetPasswordPage />} />
                  <Route path="/dashboard" element={<React.Suspense fallback={<progress />}><StaffDashboardPage /></React.Suspense>} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Route>
              </Routes>
            </BrowserRouter>
          </AudioPlayerProvider>
        </AuthProvider>
      </ThemeProvider>
    </I18nProvider>
  );
}
