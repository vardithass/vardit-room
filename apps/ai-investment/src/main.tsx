import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { getDB } from './data/db';

// Ask the browser to keep IndexedDB data (reduces the risk of iOS evicting it).
void navigator.storage?.persist?.();
void getDB().open();

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
