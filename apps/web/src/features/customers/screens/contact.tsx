import { Navigate, useParams } from "react-router";
import { DetailLayout } from "@/components/common/detail-layout";
import { Shown } from "@/components/common/shown";
import { contactQuery } from "@/features/customers/api/queries";
import { Addresses } from "@/features/customers/components/addresses";
import { ContactProperties } from "@/features/customers/components/contact-properties";
import { CustomerFrame } from "@/features/customers/components/customer-frame";
import { MissingCustomer } from "@/features/customers/components/missing-customer";
import { ContactTitle } from "@/features/customers/components/title";
import { customerPath } from "@/features/customers/model/address";
import { ContactActivity } from "@/features/sales-activity/components/activity";
import { useShell } from "@/hooks/use-shell";

export function ContactScreen() {
  const { workspace } = useShell();
  const { contactId = "" } = useParams();
  return (
    <Shown
      missing={<MissingCustomer kind="contact" id={contactId} />}
      query={contactQuery(workspace.id, contactId)}
    >
      {(contact) =>
        contact.id === contactId ? (
          <CustomerFrame key={contact.id} kind="contact" customer={contact}>
            <DetailLayout
              text={<ContactTitle contact={contact} />}
              properties={
                <>
                  <ContactProperties contact={contact} />
                  <Addresses contact={contact} />
                </>
              }
              activity={<ContactActivity contact={contact} />}
            />
          </CustomerFrame>
        ) : (
          // They became part of this one.
          <Navigate to={customerPath(workspace.id, { kind: "contact", id: contact.id })} replace />
        )
      }
    </Shown>
  );
}
