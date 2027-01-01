import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nProvider } from '@/shared/i18n/i18n';
import { installStandaloneApiBridge } from '@/standalone/api-bridge';
import App from '@/App';

import '@/styles/globals.css';
import '@/styles/app.css';
import '@/styles/style.css';

installStandaloneApiBridge();

const container = document.getElementById('root');
if (!container) throw new Error('#root is missing from index.html');

createRoot(container).render(
    <StrictMode>
        <I18nProvider>
            <App />
        </I18nProvider>
    </StrictMode>,
);
