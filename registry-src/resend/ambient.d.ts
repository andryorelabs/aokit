declare module "resend" {
  export class Resend {
    constructor(apiKey: string);
    emails: {
      send(message: {
        from: string;
        to: string | string[];
        subject: string;
        html?: string;
        text?: string;
      }): Promise<
        { data: { id: string }; error: null } | { data: null; error: { message: string } }
      >;
    };
  }
}

declare module "server-only" {}
