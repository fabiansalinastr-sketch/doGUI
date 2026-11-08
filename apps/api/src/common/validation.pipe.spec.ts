import { type ValidationError } from '@nestjs/common';
import { flattenValidationErrors } from './validation.pipe';

describe('flattenValidationErrors', () => {
  it('aplana errores anidados con la ruta del campo', () => {
    const errors: ValidationError[] = [
      { property: 'mesaId', constraints: { isUuid: 'La mesa no es válida.' }, children: [] },
      {
        property: 'items',
        children: [
          {
            property: '0',
            children: [
              {
                property: 'cantidad',
                constraints: { min: 'La cantidad debe ser al menos 1.' },
                children: [],
              },
            ],
          },
        ],
      },
    ];
    expect(flattenValidationErrors(errors)).toEqual({
      mesaId: ['La mesa no es válida.'],
      'items.0.cantidad': ['La cantidad debe ser al menos 1.'],
    });
  });
});
