import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import {
  IonButton,
  IonContent,
  IonHeader,
  IonInput,
  IonItem,
  IonList,
  IonNote,
  IonSpinner,
  IonTitle,
  IonToolbar,
} from '@ionic/angular';
import { AuthService } from '../services/auth.service';

/** The login screen: the same email and password as the Mindy on the computer */
@Component({
  selector: 'app-login',
  imports: [
    FormsModule,
    IonButton,
    IonContent,
    IonHeader,
    IonInput,
    IonItem,
    IonList,
    IonNote,
    IonSpinner,
    IonTitle,
    IonToolbar,
  ],
  template: `
    <ion-header [translucent]="true">
      <ion-toolbar>
        <ion-title>Entrar no Mindy</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="ion-padding">
      <form (ngSubmit)="submit()">
        <ion-list lines="full">
          <ion-item>
            <ion-input
              name="email"
              type="email"
              label="Email"
              labelPlacement="stacked"
              autocomplete="username"
              inputmode="email"
              [(ngModel)]="email"
            />
          </ion-item>
          <ion-item>
            <ion-input
              name="password"
              type="password"
              label="Palavra-passe"
              labelPlacement="stacked"
              autocomplete="current-password"
              enterkeyhint="go"
              [(ngModel)]="password"
            />
          </ion-item>
        </ion-list>
        @if (error(); as error) {
          <ion-note color="danger" role="alert" class="error">{{ error }}</ion-note>
        }
        <ion-button type="submit" expand="block" class="ion-margin-top" [disabled]="busy()">
          @if (busy()) {
            <ion-spinner name="crescent" />
          } @else {
            Entrar
          }
        </ion-button>
      </form>
    </ion-content>
  `,
  styles: `
    .error {
      display: block;
      margin: 12px 16px 0;
    }
  `,
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  protected email = '';
  protected password = '';
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected async submit(): Promise<void> {
    if (this.busy()) return;
    if (!this.email.trim() || !this.password) return this.error.set('Escreve o email e a palavra-passe.');
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.auth.login(this.email.trim(), this.password);
      this.password = '';
      await this.router.navigateByUrl('/home', { replaceUrl: true });
    } catch (err) {
      this.error.set(
        err instanceof DOMException && err.name === 'TimeoutError'
          ? 'A API não respondeu. Tenta outra vez.'
          : (err as Error).message,
      );
      this.password = '';
    } finally {
      this.busy.set(false);
    }
  }
}
