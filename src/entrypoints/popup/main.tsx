import React from 'react';
import ReactDOM from 'react-dom/client';
import App from '../dashboard/App';
import '@/styles/globals.css';

const root = document.getElementById('root');
if (root) {
  ReactDOM.createRoot(root).render(
    <React.StrictMode>
      <App isPopup />
    </React.StrictMode>
  );
}
