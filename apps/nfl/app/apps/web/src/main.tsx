import '@fontsource-variable/inter';
import './styles.css';
import './hub.css';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { getSaved } from './lib';

// Theme before first paint so nothing flashes.
document.documentElement.dataset['theme'] = (getSaved().night ?? true) ? 'night' : 'day';
const root = document.getElementById('root');
if (root) createRoot(root).render(<App />);
