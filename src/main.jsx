import React from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.jsx';
import { applyTheme, getTheme } from './lib/theme.js';

applyTheme(getTheme()); // before first paint, so there is no flash of the wrong palette

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
