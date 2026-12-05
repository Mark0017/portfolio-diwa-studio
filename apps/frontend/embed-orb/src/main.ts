import { bootstrapApplication } from '@angular/platform-browser';
import { App } from './app/app';
import { appConfig } from './app/app.config';
import { captureLaunchParams } from './app/shared/utils/launch-params';

// Read and clear the session token from the URL fragment before anything else runs.
captureLaunchParams();

bootstrapApplication(App, appConfig).catch((err) => console.error(err));
