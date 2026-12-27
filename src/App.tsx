import { AnimatePresence, motion, MotionConfig } from 'framer-motion';
import React from 'react';
import { FloatingAssistant } from './components/FloatingAssistant';
import { Footer } from './components/Footer';
import { Navbar } from './components/Navbar';
import { AppProvider, useApp } from './context/AppContext';
import { AboutPage } from './pages/AboutPage';
import { AdminPage } from './pages/AdminPage';
import { AssistantPage } from './pages/AssistantPage';
import { AuthPage } from './pages/AuthPage';
import { Body3DPage } from './pages/Body3DPage';
import { ComparePage } from './pages/ComparePage';
import { ContactPage } from './pages/ContactPage';
import { DashboardPage } from './pages/DashboardPage';
import { HomePage } from './pages/HomePage';
import { MedicineDetailPage } from './pages/MedicineDetailPage';
import { SavedPage } from './pages/SavedPage';
import { ScannerPage } from './pages/ScannerPage';
import { SearchPage } from './pages/SearchPage';
import { SourcesPage } from './pages/SourcesPage';

class ViewErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto max-w-2xl px-4 py-16 text-center">
          <h2 className="font-display text-xl font-bold text-slate-900">This view encountered an unexpected rendering error.</h2>
          <p className="mt-2 text-sm text-slate-600">All other MediVision AI pages remain fully available.</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false })}
            className="mt-5 cursor-pointer rounded-lg bg-[#0f4c75] px-4 py-2 text-sm font-semibold text-white"
          >
            Reload View
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function ActivePage() {
  const { route } = useApp();

  const renderPage = () => {
    switch (route.page) {
      case 'home':
        return <HomePage />;
      case 'search':
        return <SearchPage />;
      case 'medicine':
        return <MedicineDetailPage />;
      case 'compare':
        return <ComparePage />;
      case 'body3d':
        return <Body3DPage />;
      case 'assistant':
        return <AssistantPage />;
      case 'scanner':
        return <ScannerPage />;
      case 'saved':
        return <SavedPage />;
      case 'sources':
        return <SourcesPage />;
      case 'about':
        return <AboutPage />;
      case 'contact':
        return <ContactPage />;
      case 'auth':
        return <AuthPage />;
      case 'dashboard':
        return <DashboardPage />;
      case 'admin':
        return <AdminPage />;
      default:
        return <HomePage />;
    }
  };

  return (
    <AnimatePresence mode="wait">
      <motion.main
        key={`${route.page}-${route.slug || ''}-${route.category || ''}`}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.16, ease: 'easeOut' }}
        className="flex-1"
      >
        <ViewErrorBoundary>{renderPage()}</ViewErrorBoundary>
      </motion.main>
    </AnimatePresence>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AppProvider>
        <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
          <Navbar />
          <ActivePage />
          <Footer />
          <FloatingAssistant />
        </div>
      </AppProvider>
    </MotionConfig>
  );
}
