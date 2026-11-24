import { PRIVACY_CONTACT_EMAIL } from '@dogui/shared';
import { useEffect } from 'react';

/**
 * Aviso de privacidad público para quien hace un pedido online. Es un resumen en lenguaje
 * simple; la política completa está en docs/legal/politica-de-privacidad.md.
 */
export function PrivacidadPage() {
  useEffect(() => {
    document.title = 'Aviso de privacidad · doGui';
  }, []);
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col gap-5 bg-white px-5 py-8 text-slate-900">
      <h1 className="text-3xl font-extrabold">Aviso de privacidad</h1>
      <p>
        Cuando haces un pedido por internet, el restaurante o la tienda usa el sistema doGui. Esto
        es lo que pasa con tus datos.
      </p>

      <section className="flex flex-col gap-1.5">
        <h2 className="text-xl font-bold">Qué datos pedimos</h2>
        <p>
          Tu nombre, tu celular y, si pides envío, tu dirección y una referencia. Si lo escribes,
          también tu correo y las notas del pedido.
        </p>
      </section>

      <section className="flex flex-col gap-1.5">
        <h2 className="text-xl font-bold">Para qué</h2>
        <p>
          Solo para preparar, cobrar y entregar tu pedido, avisarte de su estado y cumplir las
          obligaciones de facturación. No vendemos tus datos ni los usamos para publicidad.
        </p>
      </section>

      <section className="flex flex-col gap-1.5">
        <h2 className="text-xl font-bold">Quién los ve</h2>
        <ul className="list-disc pl-5">
          <li>El restaurante o la tienda donde haces el pedido (responsable de tus datos).</li>
          <li>El repartidor, que ve tu dirección y celular para entregarte.</li>
          <li>doGui, que presta el sistema y solo trata los datos por encargo del restaurante.</li>
          <li>
            <strong>WhatsApp (Meta):</strong> solo si tocas el botón para escribirle al local. El
            mensaje puede incluir tu pedido.
          </li>
          <li>
            <strong>Google Maps:</strong> cuando el repartidor abre tu dirección en el mapa, esa
            dirección se envía a Google.
          </li>
          <li>
            <strong>Cloudflare:</strong> conecta el sistema con internet de forma segura y ve el
            tráfico en tránsito.
          </li>
        </ul>
        <p>No usamos inteligencia artificial para decidir nada sobre ti.</p>
      </section>

      <section className="flex flex-col gap-1.5">
        <h2 className="text-xl font-bold">Cuánto tiempo</h2>
        <p>
          Guardamos tu dirección y referencia mientras dura la entrega y un tiempo corto después, y
          luego se borran. El nombre, el celular y los montos del pedido se conservan el tiempo que
          exige la ley contable y tributaria.
        </p>
      </section>

      <section className="flex flex-col gap-1.5">
        <h2 className="text-xl font-bold">Tus derechos</h2>
        <p>
          Puedes pedir ver, corregir o borrar tus datos, oponerte a su uso o llevártelos. Escríbele
          al restaurante donde hiciste el pedido
          {PRIVACY_CONTACT_EMAIL ? (
            <>
              {' '}
              o a{' '}
              <a className="font-bold underline" href={`mailto:${PRIVACY_CONTACT_EMAIL}`}>
                {PRIVACY_CONTACT_EMAIL}
              </a>
            </>
          ) : null}
          . Si no estás conforme, puedes reclamar ante la Autoridad de Protección de Datos
          Personales del Ecuador.
        </p>
      </section>
    </main>
  );
}
