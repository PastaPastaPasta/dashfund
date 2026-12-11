import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '@/auth/AuthContext';
import { Layout } from '@/components/Layout';
import { ToastProvider } from '@/components/Toast';
import { About } from '@/pages/About';
import { Dashboard, EditFundraiser } from '@/pages/Dashboard';
import { Explore } from '@/pages/Explore';
import { Fundraiser } from '@/pages/Fundraiser';
import { Home } from '@/pages/Home';
import { HowItWorks } from '@/pages/HowItWorks';
import { NotFound } from '@/pages/NotFound';
import { Review } from '@/pages/Review';
import { Start } from '@/pages/Start';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 2, refetchOnWindowFocus: false } },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || undefined}>
            <Routes>
              <Route element={<Layout />}>
                <Route index element={<Home />} />
                <Route path="explore" element={<Explore />} />
                <Route path="f/:id" element={<Fundraiser />} />
                <Route path="start" element={<Start />} />
                <Route path="dashboard" element={<Dashboard />} />
                <Route path="dashboard/:id" element={<EditFundraiser />} />
                <Route path="review" element={<Review />} />
                <Route path="how-it-works" element={<HowItWorks />} />
                <Route path="about" element={<About />} />
                <Route path="*" element={<NotFound />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}
