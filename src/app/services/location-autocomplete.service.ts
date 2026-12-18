/// <reference types="google.maps" />
import { Injectable, NgZone } from '@angular/core';
import { Loader } from '@googlemaps/js-api-loader';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export interface PlaceEntry {
  name: string;
  lat: number | null;
  lng: number | null;
  /** Set when the place came from a Places lookup; screens that also store these read them. */
  city?: string;
  state?: string;
  placeId?: string;
}

/** One suggestion in the dropdown. `prediction` is Google's own object, needed to look the place up. */
export interface PlaceSuggestion {
  description: string;
  place_id: string;
  main_text: string;
  prediction?: any;
}

/**
 * Google Places helper shared by the location inputs. It uses the current Places API (AutocompleteSuggestion and
 * Place): Google no longer gives the older AutocompleteService / PlacesService to projects created after
 * March 2025, and calls to it are refused. Maps is loaded once (shared promise) and every failure degrades to
 * "no suggestions", so callers can always fall back to free text.
 */
@Injectable({ providedIn: 'root' })
export class LocationAutocompleteService {
  private loadPromise: Promise<boolean> | null = null;
  private places: any;
  private sessionToken: any;

  constructor(private ngZone: NgZone) {}

  /** Resolves true once Places is usable, false when it cannot be loaded. Never rejects. */
  ready(): Promise<boolean> {
    if (!this.loadPromise) {
      this.loadPromise = this.init();
    }
    return this.loadPromise;
  }

  private async init(): Promise<boolean> {
    try {
      this.places = await this.loadPlaces();
      return !!this.places?.AutocompleteSuggestion;
    } catch (error) {
      console.error('Google Maps could not be loaded; locations fall back to free text.', error);
      return false;
    }
  }

  /** The Places library. Overridable for tests. Uses an already loaded Maps if the page has one. */
  protected loadPlaces(): Promise<any> {
    const existing = (window as any).google?.maps?.places;
    if (existing?.AutocompleteSuggestion) {
      return Promise.resolve(existing);
    }
    const loader = new Loader({ apiKey: environment.googleMapsApiKey, version: 'weekly' });
    return loader.importLibrary('places');
  }

  predictions(term: string): Observable<PlaceSuggestion[]> {
    return new Observable<PlaceSuggestion[]>(observer => {
      let cancelled = false;
      const emit = (list: PlaceSuggestion[]) => {
        if (cancelled) { return; }
        this.ngZone.run(() => { observer.next(list); observer.complete(); });
      };
      if (!term || !term.trim()) {
        emit([]);
        return;
      }
      this.ready().then(async ok => {
        if (!ok) { emit([]); return; }
        try {
          if (!this.sessionToken) {
            this.sessionToken = new this.places.AutocompleteSessionToken();
          }
          const { suggestions } = await this.places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
            input: term,
            includedPrimaryTypes: ['(regions)'],
            sessionToken: this.sessionToken
          });
          emit((suggestions || [])
            .filter((s: any) => s.placePrediction)
            .map((s: any): PlaceSuggestion => ({
              description: String(s.placePrediction.text?.text ?? ''),
              place_id: s.placePrediction.placeId,
              main_text: String(s.placePrediction.mainText?.text ?? ''),
              prediction: s.placePrediction
            })));
        } catch {
          emit([]);
        }
      });
      return () => { cancelled = true; };
    });
  }

  /** Place details to `{name, lat, lng}`; the name is built as area, city, district, state. */
  resolve(suggestion: PlaceSuggestion): Observable<PlaceEntry> {
    return new Observable<PlaceEntry>(observer => {
      let cancelled = false;
      const emit = (entry: PlaceEntry) => {
        if (cancelled) { return; }
        this.ngZone.run(() => { observer.next(entry); observer.complete(); });
      };
      const fallback = (): PlaceEntry => ({ name: suggestion.description, lat: null, lng: null });
      if (!suggestion.place_id || !suggestion.prediction) {
        emit(fallback());
        return;
      }
      this.ready().then(async ok => {
        if (!ok) { emit(fallback()); return; }
        try {
          const place = suggestion.prediction.toPlace();
          await place.fetchFields({ fields: ['addressComponents', 'location', 'displayName'] });
          emit(place.addressComponents ? this.toEntry(place, suggestion) : fallback());
        } catch {
          emit(fallback());
        } finally {
          this.sessionToken = undefined;  // a session ends when its place is looked up
        }
      });
      return () => { cancelled = true; };
    });
  }

  private toEntry(place: any, suggestion: PlaceSuggestion): PlaceEntry {
    let area = '';
    let city = '';
    let district = '';
    let state = '';
    for (const component of place.addressComponents || []) {
      const types: string[] = component.types || [];
      if (types.includes('sublocality') || types.includes('neighborhood')) {
        if (!area) { area = component.longText; }
      } else if (types.includes('locality')) {
        city = component.longText;
      } else if (types.includes('administrative_area_level_3') && !district) {
        district = component.longText;
      } else if (types.includes('administrative_area_level_2') && !district) {
        district = component.longText;
      } else if (types.includes('administrative_area_level_1')) {
        state = component.longText;
      }
    }
    if (!city) { city = suggestion.main_text || ''; }
    const formatted = [area, city, district, state].filter(Boolean).join(', ');
    const lat = place.location?.lat?.() ?? null;
    const lng = place.location?.lng?.() ?? null;
    return { name: formatted || suggestion.description, lat, lng, city, state, placeId: suggestion.place_id };
  }
}
