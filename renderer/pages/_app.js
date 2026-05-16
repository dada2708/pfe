import '../styles/globals.css';
import { AuthProvider } from '../lib/auth';
import { ThemeProvider } from '../lib/theme';
import Toaster from '../components/Toaster';

export default function App({ Component, pageProps }) {
  return (
    <ThemeProvider>
      <AuthProvider>
        <Component {...pageProps} />
        <Toaster />
      </AuthProvider>
    </ThemeProvider>
  );
}