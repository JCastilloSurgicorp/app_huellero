import { Component, ViewEncapsulation } from '@angular/core';

@Component({
  selector: '[app-login]',
  templateUrl: './login.component.html',
  styleUrl: './login.component.css',
  encapsulation: ViewEncapsulation.None,
})
export class LoginComponent {
  verClave = false;
}
