import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './app/App';
import { SafetyNet } from './app/SafetyNet';
import './styles.css';

createRoot(document.getElementById('root')!).render(<StrictMode><SafetyNet><App /></SafetyNet></StrictMode>);
