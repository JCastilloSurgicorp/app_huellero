import { AfterViewInit, Component, ViewEncapsulation } from '@angular/core';

import { environment } from '../environments/environment';
import { iniciarHuellero } from './legacy/huellero-legacy.js';
import { CabeceraComponent } from './layout/cabecera/cabecera.component';
import { NavegacionComponent } from './layout/navegacion/navegacion.component';
import { DashboardComponent } from './pestanas/dashboard/dashboard.component';
import { EmpleadosComponent } from './pestanas/empleados/empleados.component';
import { HorariosComponent } from './pestanas/horarios/horarios.component';
import { AsignacionComponent } from './pestanas/asignacion/asignacion.component';
import { TardanzasComponent } from './pestanas/tardanzas/tardanzas.component';
import { ValidarComponent } from './pestanas/validar/validar.component';
import { EmergenciasComponent } from './pestanas/emergencias/emergencias.component';
import { DialogoWhatsappComponent } from './pestanas/emergencias/dialogo-whatsapp/dialogo-whatsapp.component';
import { DialogoPublicarComponent } from './pestanas/emergencias/dialogo-publicar/dialogo-publicar.component';
import { ReportesComponent } from './pestanas/reportes/reportes.component';
import { RolesComponent } from './pestanas/roles/roles.component';
import { RemotoComponent } from './pestanas/remoto/remoto.component';
import { SupervisionComponent } from './pestanas/supervision/supervision.component';
import { ReglasComponent } from './layout/reglas/reglas.component';
import { LoginComponent } from './layout/login/login.component';
import { ModalImportacionComponent } from './layout/modal-importacion/modal-importacion.component';

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  encapsulation: ViewEncapsulation.None,
  imports: [
    CabeceraComponent,
    NavegacionComponent,
    DashboardComponent,
    EmpleadosComponent,
    HorariosComponent,
    AsignacionComponent,
    TardanzasComponent,
    ValidarComponent,
    EmergenciasComponent,
    DialogoWhatsappComponent,
    DialogoPublicarComponent,
    ReportesComponent,
    RolesComponent,
    RemotoComponent,
    SupervisionComponent,
    ReglasComponent,
    LoginComponent,
    ModalImportacionComponent,
  ],
})
export class AppComponent implements AfterViewInit {
  ngAfterViewInit(): void {
    // Fase 1: la lógica sigue en el script original, que trabaja sobre el DOM ya renderizado.
    iniciarHuellero({ apiUrl: environment.apiUrl });
  }
}
