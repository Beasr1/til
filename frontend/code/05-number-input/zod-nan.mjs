// What Zod 3 and Zod 4 say about NaN, with and without a custom message.
import { z as z3 } from 'zod3';
import { z as z4 } from 'zod4';

const message = (schema) => schema.safeParse(NaN).error?.issues[0].message;
console.table([
  { zod: 3, schema: 'z.number()', 'message for NaN': message(z3.number()) },
  { zod: 3, schema: "z.number({ invalid_type_error: 'Whole number, please' })", 'message for NaN': message(z3.number({ invalid_type_error: 'Whole number, please' })) },
  { zod: 4, schema: 'z.number()', 'message for NaN': message(z4.number()) },
  { zod: 4, schema: "z.number({ invalid_type_error: 'Whole number, please' })", 'message for NaN': message(z4.number({ invalid_type_error: 'Whole number, please' })) },
  { zod: 4, schema: "z.number({ error: 'Whole number, please' })", 'message for NaN': message(z4.number({ error: 'Whole number, please' })) },
]);
console.log(`null passes .nullable(): zod 3 ${z3.number().nullable().safeParse(null).success}, zod 4 ${z4.number().nullable().safeParse(null).success}`);
