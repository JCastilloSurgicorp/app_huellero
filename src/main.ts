import { provideHttpClient, withFetch } from '@angular/common/http';
import { provideExperimentalZonelessChangeDetection } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';

import { AppComponent } from './app/app.component';

// Sin zone.js: las pantallas de la fase 1 son estáticas y la lógica (legacy) maneja el DOM.
bootstrapApplication(AppComponent, {
  providers: [provideExperimentalZonelessChangeDetection(), provideHttpClient(withFetch())],
}).catch((err) => console.error(err));
