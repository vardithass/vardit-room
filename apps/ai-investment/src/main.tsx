import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import '@fontsource/ibm-plex-sans-hebrew/hebrew-400.css';
import '@fontsource/ibm-plex-sans-hebrew/hebrew-600.css';
import '@fontsource/ibm-plex-sans-hebrew/hebrew-700.css';
import '@fontsource/ibm-plex-sans-hebrew/latin-400.css';
import '@fontsource/ibm-plex-sans-hebrew/latin-600.css';
import '@fontsource/ibm-plex-sans-hebrew/latin-700.css';
import './index.css';
import { getDB } from './data/db';

// Ask the browser to keep IndexedDB data (reduces the risk of iOS evicting it).
void navigator.storage?.persist?.();
void getDB().open();

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
