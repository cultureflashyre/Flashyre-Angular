/// <reference types="google.maps" />
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { LocationAutocompleteService } from './location-autocomplete.service';

function installFakeMaps(): any {
  const state = { fetchCalls: 0, requests: [] as any[], fieldRequests: [] as any[] };
  const place = {
    addressComponents: [
      { longText: 'Keshwapur', types: ['sublocality'] },
      { longText: 'Hubli', types: ['locality'] },
      { longText: 'Dharwad', types: ['administrative_area_level_2'] },
      { longText: 'Karnataka', types: ['administrative_area_level_1'] },
    ],
    location: { lat: () => 15.36, lng: () => 75.12 },
    fetchFields: async (req: any) => { state.fieldRequests.push(req); },
  };
  (window as any).google = {
    maps: {
      places: {
        AutocompleteSessionToken: class {},
        AutocompleteSuggestion: {
          fetchAutocompleteSuggestions: async (req: any) => {
            state.fetchCalls++;
            state.requests.push(req);
            return {
              suggestions: [{
                placePrediction: {
                  placeId: 'p1',
                  text: { text: 'Hubli, Karnataka, India' },
                  mainText: { text: 'Hubli' },
                  toPlace: () => place,
                },
              }],
            };
          },
        },
      },
    },
  };
  return state;
}

describe('LocationAutocompleteService', () => {
  afterEach(() => { delete (window as any).google; });

  it('loads once and returns suggestions for regions, in the shape the input shows', async () => {
    const state = installFakeMaps();
    const service = TestBed.inject(LocationAutocompleteService);
    expect(await service.ready()).toBeTrue();
    expect(await service.ready()).toBeTrue();
    const list = await firstValueFrom(service.predictions('Hub'));
    expect(list.length).toBe(1);
    expect(list[0].description).toBe('Hubli, Karnataka, India');
    expect(list[0].place_id).toBe('p1');
    expect(list[0].main_text).toBe('Hubli');
    expect(state.fetchCalls).toBe(1);
    expect(state.requests[0].input).toBe('Hub');
    expect(state.requests[0].includedPrimaryTypes).toEqual(['(regions)']);
    expect(state.requests[0].sessionToken).toBeDefined();
  });

  it('returns an empty list for blank terms', async () => {
    installFakeMaps();
    const service = TestBed.inject(LocationAutocompleteService);
    expect(await firstValueFrom(service.predictions('  '))).toEqual([]);
  });

  it('resolves a suggestion to area, city, district, state with coordinates', async () => {
    const state = installFakeMaps();
    const service = TestBed.inject(LocationAutocompleteService);
    const [suggestion] = await firstValueFrom(service.predictions('Hub'));
    const entry = await firstValueFrom(service.resolve(suggestion));
    expect(entry).toEqual({
      name: 'Keshwapur, Hubli, Dharwad, Karnataka', lat: 15.36, lng: 75.12,
      city: 'Hubli', state: 'Karnataka', placeId: 'p1'
    });
    expect(state.fieldRequests[0].fields).toEqual(['addressComponents', 'location', 'displayName']);
  });

  it('falls back to the suggestion text without a place id', async () => {
    installFakeMaps();
    const service = TestBed.inject(LocationAutocompleteService);
    const entry = await firstValueFrom(service.resolve({ description: 'Somewhere', place_id: '', main_text: '' }));
    expect(entry).toEqual({ name: 'Somewhere', lat: null, lng: null });
  });

  it('never throws when Maps fails to load: ready is false and predictions are empty', async () => {
    const service = TestBed.inject(LocationAutocompleteService);
    spyOn<any>(service, 'loadPlaces').and.callFake(() => Promise.reject(new Error('blocked')));
    spyOn(console, 'error');
    expect(await service.ready()).toBeFalse();
    expect(await firstValueFrom(service.predictions('Hub'))).toEqual([]);
    const entry = await firstValueFrom(service.resolve({ description: 'Hubli', place_id: 'p1', main_text: 'Hubli' }));
    expect(entry).toEqual({ name: 'Hubli', lat: null, lng: null });
  });

  it('keeps the typed text when a request is refused (for example the project has no access)', async () => {
    installFakeMaps();
    (window as any).google.maps.places.AutocompleteSuggestion.fetchAutocompleteSuggestions =
      () => Promise.reject(new Error('REQUEST_DENIED'));
    const service = TestBed.inject(LocationAutocompleteService);
    expect(await firstValueFrom(service.predictions('Hub'))).toEqual([]);
  });
});
