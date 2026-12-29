import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/eb-garamond/400.css';
import '@fontsource/eb-garamond/400-italic.css';
import '@fontsource/eb-garamond/600.css';
import '@fontsource/im-fell-english/400.css';
import '@fontsource/im-fell-english/400-italic.css';
import '@fontsource/tangerine/700.css';
import '@fontsource/caveat/500.css';
import '@fontsource/homemade-apple/400.css';
import '@fontsource/reenie-beanie/400.css';
import '@fontsource/special-elite/400.css';
import '@fontsource/rye/400.css';
import '@fontsource/unifrakturcook/700.css';
import '@fontsource/noto-sans-runic/400.css';
import '@fontsource/noto-sans-ogham/400.css';
import '../shared/fonts/tengwar.css';
import '../shared/theme-art.css';
import '../shared/theme.css';
import '../shared/paper.css';
import '../shared/handout.css';
import './styles.css';
import App from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
