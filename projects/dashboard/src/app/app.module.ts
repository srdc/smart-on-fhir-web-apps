import { NgModule } from '@angular/core';
import { BrowserModule } from '@angular/platform-browser';

import { AppRoutingModule } from './app-routing.module';
import { AppComponent } from './app.component';
import { DashboardComponent } from './dashboard/dashboard.component';
import {SmartOnFhirModule} from "ng-smart-on-fhir";
import {environment} from "../environments/environment";
import {HttpClientModule} from "@angular/common/http";
import {SidebarModule, HeaderModule} from "ui-components";
import { ApplicationMetadataComponent } from './application-metadata/application-metadata.component';
import { PerformanceChartComponent } from './application-metadata/performance-chart/performance-chart.component';
import { BaseChartDirective, provideCharts, withDefaultRegisterables} from 'ng2-charts';
import { PerformanceTableComponent } from './application-metadata/performance-chart/performance-table/performance-table.component';
import { ShapBeeswarmComponent } from './application-metadata/shap-beeswarm/shap-beeswarm.component';
import { FormsModule } from '@angular/forms';
import { CalibrationCurveComponent } from './application-metadata/calibration-curve/calibration-curve.component';

@NgModule({
  declarations: [
    AppComponent,
    DashboardComponent,
    ApplicationMetadataComponent,
    PerformanceChartComponent,
    PerformanceTableComponent,
    ShapBeeswarmComponent,
    CalibrationCurveComponent
  ],
  imports: [
    HttpClientModule,
    BrowserModule,
    AppRoutingModule,
    HeaderModule,
    SidebarModule,
    SmartOnFhirModule.forRoot(environment.smart),
    BaseChartDirective,
    FormsModule,
  ],
  providers: [
    provideCharts(withDefaultRegisterables())
  ],
  bootstrap: [AppComponent]
})
export class AppModule { }
