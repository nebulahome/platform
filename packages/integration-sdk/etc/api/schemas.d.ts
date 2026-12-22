import { L as JsonObject, l as TemplateValue } from "./chunks/node-index.js";
import { z } from "zod";
//#region src/schemas.d.ts
/** Each file's schema, by the name its JSON Schema is written under. */
export declare const BUNDLE_FILE_SCHEMAS: {
  readonly manifest: z.ZodObject<{
    id: z.ZodString;
    name: z.ZodString;
    description: z.ZodOptional<z.ZodString>;
    url: z.ZodOptional<z.ZodURL>;
    color: z.ZodOptional<z.ZodString>;
    logo: z.ZodOptional<z.ZodPipe<z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
      path: z.ZodString;
      padding: z.ZodDefault<z.ZodInt>;
    }, z.core.$strict>]>, z.ZodTransform<{
      path: string;
      padding: number;
    }, string | {
      path: string;
      padding: number;
    }>>>;
    internetRequired: z.ZodDefault<z.ZodBoolean>;
    twins: z.ZodOptional<z.ZodArray<z.ZodEnum<{
      serial: "serial";
      mac: "mac";
    }>>>;
    twinsPrefer: z.ZodOptional<z.ZodArray<z.ZodString>>;
    containers: z.ZodDefault<z.ZodArray<z.ZodObject<{
      id: z.ZodString;
      name: z.ZodString;
      image: z.ZodString;
      minVersion: z.ZodString;
      volumes: z.ZodDefault<z.ZodArray<z.ZodObject<{
        name: z.ZodString;
        path: z.ZodString;
        cache: z.ZodDefault<z.ZodBoolean>;
      }, z.core.$strict>>>;
      env: z.ZodDefault<z.ZodArray<z.ZodObject<{
        name: z.ZodString;
        value: z.ZodString;
        when: z.ZodOptional<z.ZodObject<{
          key: z.ZodString;
          equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
        }, z.core.$strict>>;
      }, z.core.$strict>>>;
      devices: z.ZodDefault<z.ZodArray<z.ZodObject<{
        host: z.ZodString;
        container: z.ZodString;
        when: z.ZodOptional<z.ZodObject<{
          key: z.ZodString;
          equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
        }, z.core.$strict>>;
      }, z.core.$strict>>>;
      ports: z.ZodDefault<z.ZodArray<z.ZodObject<{
        container: z.ZodUnion<readonly [z.ZodInt, z.ZodString]>;
        host: z.ZodUnion<readonly [z.ZodInt, z.ZodString]>;
        protocol: z.ZodDefault<z.ZodEnum<{
          tcp: "tcp";
          udp: "udp";
        }>>;
        when: z.ZodOptional<z.ZodObject<{
          key: z.ZodString;
          equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
        }, z.core.$strict>>;
      }, z.core.$strict>>>;
      seed: z.ZodDefault<z.ZodArray<z.ZodObject<{
        volume: z.ZodString;
        path: z.ZodString;
        content: z.ZodString;
      }, z.core.$strict>>>;
      mqttTopics: z.ZodOptional<z.ZodArray<z.ZodString>>;
      webPort: z.ZodOptional<z.ZodUnion<readonly [z.ZodInt, z.ZodString]>>;
      webPortWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      ingress: z.ZodOptional<z.ZodObject<{
        port: z.ZodUnion<readonly [z.ZodInt, z.ZodString]>;
      }, z.core.$strict>>;
      hostNetwork: z.ZodOptional<z.ZodLiteral<true>>;
      command: z.ZodOptional<z.ZodArray<z.ZodString>>;
      healthcheck: z.ZodOptional<z.ZodObject<{
        test: z.ZodArray<z.ZodString>;
        intervalMs: z.ZodOptional<z.ZodInt>;
        timeoutMs: z.ZodOptional<z.ZodInt>;
        retries: z.ZodOptional<z.ZodInt>;
        startPeriodMs: z.ZodOptional<z.ZodInt>;
      }, z.core.$strict>>;
      dependsOn: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodEnum<{
        started: "started";
        healthy: "healthy";
      }>>>;
    }, z.core.$strict>>>;
    requires: z.ZodDefault<z.ZodObject<{
      platform: z.ZodOptional<z.ZodString>;
      packages: z.ZodDefault<z.ZodRecord<z.ZodString, z.ZodString>>;
      services: z.ZodDefault<z.ZodArray<z.ZodString>>;
    }, z.core.$strict>>;
  }, z.core.$strict>;
  readonly settings: z.ZodObject<{
    constants: z.ZodDefault<z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>>;
    fields: z.ZodDefault<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
      key: z.ZodString;
      use: z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodDiscriminatedUnion<[z.ZodObject<{
      type: z.ZodLiteral<"text">;
      placeholder: z.ZodOptional<z.ZodString>;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      minLength: z.ZodOptional<z.ZodInt>;
      maxLength: z.ZodDefault<z.ZodInt>;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"secret">;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      minLength: z.ZodOptional<z.ZodInt>;
      maxLength: z.ZodDefault<z.ZodInt>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"number">;
      min: z.ZodOptional<z.ZodNumber>;
      max: z.ZodOptional<z.ZodNumber>;
      isInteger: z.ZodDefault<z.ZodBoolean>;
      unit: z.ZodOptional<z.ZodString>;
      default: z.ZodOptional<z.ZodNumber>;
      warnBelow: z.ZodOptional<z.ZodNumber>;
      warning: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"boolean">;
      default: z.ZodOptional<z.ZodBoolean>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"choice">;
      choices: z.ZodArray<z.ZodObject<{
        value: z.ZodString;
        label: z.ZodString;
      }, z.core.$strict>>;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"list">;
      placeholder: z.ZodOptional<z.ZodString>;
      minItems: z.ZodDefault<z.ZodInt>;
      maxItems: z.ZodDefault<z.ZodInt>;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"entity">;
      domains: z.ZodOptional<z.ZodArray<z.ZodEnum<{
        number: "number";
        light: "light";
        switch: "switch";
        sensor: "sensor";
        binary_sensor: "binary_sensor";
        cover: "cover";
        lock: "lock";
        climate: "climate";
        media_player: "media_player";
        camera: "camera";
        button: "button";
        event: "event";
        update: "update";
        lawn_mower: "lawn_mower";
        select: "select";
        time: "time";
        vacuum: "vacuum";
        fan: "fan";
        device_tracker: "device_tracker";
        geo_location: "geo_location";
        image: "image";
        custom: "custom";
        alias: "alias";
      }>>>;
      capabilities: z.ZodOptional<z.ZodArray<z.ZodString>>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"device">;
      vendor: z.ZodOptional<z.ZodString>;
      drivers: z.ZodOptional<z.ZodArray<z.ZodString>>;
      models: z.ZodOptional<z.ZodArray<z.ZodString>>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"icon">;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>], "type">]>>>;
  }, z.core.$strict>;
  readonly account: z.ZodObject<{
    name: z.ZodString;
    help: z.ZodOptional<z.ZodString>;
    fields: z.ZodPipe<z.ZodObject<{
      constants: z.ZodDefault<z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>>;
      fields: z.ZodDefault<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
        key: z.ZodString;
        use: z.ZodEnum<{
          latitude: "latitude";
          longitude: "longitude";
          password: "password";
          username: "username";
          host: "host";
          port: "port";
          token: "token";
          apiKey: "apiKey";
          serial: "serial";
          unitId: "unitId";
        }>;
        help: z.ZodOptional<z.ZodString>;
        isRequired: z.ZodOptional<z.ZodBoolean>;
        fromAccount: z.ZodOptional<z.ZodBoolean>;
      }, z.core.$strict>, z.ZodDiscriminatedUnion<[z.ZodObject<{
        type: z.ZodLiteral<"text">;
        placeholder: z.ZodOptional<z.ZodString>;
        pattern: z.ZodOptional<z.ZodString>;
        patternMessage: z.ZodOptional<z.ZodString>;
        minLength: z.ZodOptional<z.ZodInt>;
        maxLength: z.ZodDefault<z.ZodInt>;
        default: z.ZodOptional<z.ZodString>;
        key: z.ZodString;
        use: z.ZodOptional<z.ZodEnum<{
          latitude: "latitude";
          longitude: "longitude";
          password: "password";
          username: "username";
          host: "host";
          port: "port";
          token: "token";
          apiKey: "apiKey";
          serial: "serial";
          unitId: "unitId";
        }>>;
        label: z.ZodString;
        help: z.ZodOptional<z.ZodString>;
        isRequired: z.ZodDefault<z.ZodBoolean>;
        shownWhen: z.ZodOptional<z.ZodObject<{
          key: z.ZodString;
          equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
        }, z.core.$strict>>;
        isLive: z.ZodOptional<z.ZodBoolean>;
        isAdvanced: z.ZodOptional<z.ZodBoolean>;
        fromAccount: z.ZodOptional<z.ZodBoolean>;
      }, z.core.$strict>, z.ZodObject<{
        type: z.ZodLiteral<"secret">;
        pattern: z.ZodOptional<z.ZodString>;
        patternMessage: z.ZodOptional<z.ZodString>;
        minLength: z.ZodOptional<z.ZodInt>;
        maxLength: z.ZodDefault<z.ZodInt>;
        key: z.ZodString;
        use: z.ZodOptional<z.ZodEnum<{
          latitude: "latitude";
          longitude: "longitude";
          password: "password";
          username: "username";
          host: "host";
          port: "port";
          token: "token";
          apiKey: "apiKey";
          serial: "serial";
          unitId: "unitId";
        }>>;
        label: z.ZodString;
        help: z.ZodOptional<z.ZodString>;
        isRequired: z.ZodDefault<z.ZodBoolean>;
        shownWhen: z.ZodOptional<z.ZodObject<{
          key: z.ZodString;
          equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
        }, z.core.$strict>>;
        isLive: z.ZodOptional<z.ZodBoolean>;
        isAdvanced: z.ZodOptional<z.ZodBoolean>;
        fromAccount: z.ZodOptional<z.ZodBoolean>;
      }, z.core.$strict>, z.ZodObject<{
        type: z.ZodLiteral<"number">;
        min: z.ZodOptional<z.ZodNumber>;
        max: z.ZodOptional<z.ZodNumber>;
        isInteger: z.ZodDefault<z.ZodBoolean>;
        unit: z.ZodOptional<z.ZodString>;
        default: z.ZodOptional<z.ZodNumber>;
        warnBelow: z.ZodOptional<z.ZodNumber>;
        warning: z.ZodOptional<z.ZodString>;
        key: z.ZodString;
        use: z.ZodOptional<z.ZodEnum<{
          latitude: "latitude";
          longitude: "longitude";
          password: "password";
          username: "username";
          host: "host";
          port: "port";
          token: "token";
          apiKey: "apiKey";
          serial: "serial";
          unitId: "unitId";
        }>>;
        label: z.ZodString;
        help: z.ZodOptional<z.ZodString>;
        isRequired: z.ZodDefault<z.ZodBoolean>;
        shownWhen: z.ZodOptional<z.ZodObject<{
          key: z.ZodString;
          equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
        }, z.core.$strict>>;
        isLive: z.ZodOptional<z.ZodBoolean>;
        isAdvanced: z.ZodOptional<z.ZodBoolean>;
        fromAccount: z.ZodOptional<z.ZodBoolean>;
      }, z.core.$strict>, z.ZodObject<{
        type: z.ZodLiteral<"boolean">;
        default: z.ZodOptional<z.ZodBoolean>;
        key: z.ZodString;
        use: z.ZodOptional<z.ZodEnum<{
          latitude: "latitude";
          longitude: "longitude";
          password: "password";
          username: "username";
          host: "host";
          port: "port";
          token: "token";
          apiKey: "apiKey";
          serial: "serial";
          unitId: "unitId";
        }>>;
        label: z.ZodString;
        help: z.ZodOptional<z.ZodString>;
        isRequired: z.ZodDefault<z.ZodBoolean>;
        shownWhen: z.ZodOptional<z.ZodObject<{
          key: z.ZodString;
          equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
        }, z.core.$strict>>;
        isLive: z.ZodOptional<z.ZodBoolean>;
        isAdvanced: z.ZodOptional<z.ZodBoolean>;
        fromAccount: z.ZodOptional<z.ZodBoolean>;
      }, z.core.$strict>, z.ZodObject<{
        type: z.ZodLiteral<"choice">;
        choices: z.ZodArray<z.ZodObject<{
          value: z.ZodString;
          label: z.ZodString;
        }, z.core.$strict>>;
        default: z.ZodOptional<z.ZodString>;
        key: z.ZodString;
        use: z.ZodOptional<z.ZodEnum<{
          latitude: "latitude";
          longitude: "longitude";
          password: "password";
          username: "username";
          host: "host";
          port: "port";
          token: "token";
          apiKey: "apiKey";
          serial: "serial";
          unitId: "unitId";
        }>>;
        label: z.ZodString;
        help: z.ZodOptional<z.ZodString>;
        isRequired: z.ZodDefault<z.ZodBoolean>;
        shownWhen: z.ZodOptional<z.ZodObject<{
          key: z.ZodString;
          equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
        }, z.core.$strict>>;
        isLive: z.ZodOptional<z.ZodBoolean>;
        isAdvanced: z.ZodOptional<z.ZodBoolean>;
        fromAccount: z.ZodOptional<z.ZodBoolean>;
      }, z.core.$strict>, z.ZodObject<{
        type: z.ZodLiteral<"list">;
        placeholder: z.ZodOptional<z.ZodString>;
        minItems: z.ZodDefault<z.ZodInt>;
        maxItems: z.ZodDefault<z.ZodInt>;
        pattern: z.ZodOptional<z.ZodString>;
        patternMessage: z.ZodOptional<z.ZodString>;
        key: z.ZodString;
        use: z.ZodOptional<z.ZodEnum<{
          latitude: "latitude";
          longitude: "longitude";
          password: "password";
          username: "username";
          host: "host";
          port: "port";
          token: "token";
          apiKey: "apiKey";
          serial: "serial";
          unitId: "unitId";
        }>>;
        label: z.ZodString;
        help: z.ZodOptional<z.ZodString>;
        isRequired: z.ZodDefault<z.ZodBoolean>;
        shownWhen: z.ZodOptional<z.ZodObject<{
          key: z.ZodString;
          equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
        }, z.core.$strict>>;
        isLive: z.ZodOptional<z.ZodBoolean>;
        isAdvanced: z.ZodOptional<z.ZodBoolean>;
        fromAccount: z.ZodOptional<z.ZodBoolean>;
      }, z.core.$strict>, z.ZodObject<{
        type: z.ZodLiteral<"entity">;
        domains: z.ZodOptional<z.ZodArray<z.ZodEnum<{
          number: "number";
          light: "light";
          switch: "switch";
          sensor: "sensor";
          binary_sensor: "binary_sensor";
          cover: "cover";
          lock: "lock";
          climate: "climate";
          media_player: "media_player";
          camera: "camera";
          button: "button";
          event: "event";
          update: "update";
          lawn_mower: "lawn_mower";
          select: "select";
          time: "time";
          vacuum: "vacuum";
          fan: "fan";
          device_tracker: "device_tracker";
          geo_location: "geo_location";
          image: "image";
          custom: "custom";
          alias: "alias";
        }>>>;
        capabilities: z.ZodOptional<z.ZodArray<z.ZodString>>;
        key: z.ZodString;
        use: z.ZodOptional<z.ZodEnum<{
          latitude: "latitude";
          longitude: "longitude";
          password: "password";
          username: "username";
          host: "host";
          port: "port";
          token: "token";
          apiKey: "apiKey";
          serial: "serial";
          unitId: "unitId";
        }>>;
        label: z.ZodString;
        help: z.ZodOptional<z.ZodString>;
        isRequired: z.ZodDefault<z.ZodBoolean>;
        shownWhen: z.ZodOptional<z.ZodObject<{
          key: z.ZodString;
          equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
        }, z.core.$strict>>;
        isLive: z.ZodOptional<z.ZodBoolean>;
        isAdvanced: z.ZodOptional<z.ZodBoolean>;
        fromAccount: z.ZodOptional<z.ZodBoolean>;
      }, z.core.$strict>, z.ZodObject<{
        type: z.ZodLiteral<"device">;
        vendor: z.ZodOptional<z.ZodString>;
        drivers: z.ZodOptional<z.ZodArray<z.ZodString>>;
        models: z.ZodOptional<z.ZodArray<z.ZodString>>;
        key: z.ZodString;
        use: z.ZodOptional<z.ZodEnum<{
          latitude: "latitude";
          longitude: "longitude";
          password: "password";
          username: "username";
          host: "host";
          port: "port";
          token: "token";
          apiKey: "apiKey";
          serial: "serial";
          unitId: "unitId";
        }>>;
        label: z.ZodString;
        help: z.ZodOptional<z.ZodString>;
        isRequired: z.ZodDefault<z.ZodBoolean>;
        shownWhen: z.ZodOptional<z.ZodObject<{
          key: z.ZodString;
          equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
        }, z.core.$strict>>;
        isLive: z.ZodOptional<z.ZodBoolean>;
        isAdvanced: z.ZodOptional<z.ZodBoolean>;
        fromAccount: z.ZodOptional<z.ZodBoolean>;
      }, z.core.$strict>, z.ZodObject<{
        type: z.ZodLiteral<"icon">;
        default: z.ZodOptional<z.ZodString>;
        key: z.ZodString;
        use: z.ZodOptional<z.ZodEnum<{
          latitude: "latitude";
          longitude: "longitude";
          password: "password";
          username: "username";
          host: "host";
          port: "port";
          token: "token";
          apiKey: "apiKey";
          serial: "serial";
          unitId: "unitId";
        }>>;
        label: z.ZodString;
        help: z.ZodOptional<z.ZodString>;
        isRequired: z.ZodDefault<z.ZodBoolean>;
        shownWhen: z.ZodOptional<z.ZodObject<{
          key: z.ZodString;
          equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
        }, z.core.$strict>>;
        isLive: z.ZodOptional<z.ZodBoolean>;
        isAdvanced: z.ZodOptional<z.ZodBoolean>;
        fromAccount: z.ZodOptional<z.ZodBoolean>;
      }, z.core.$strict>], "type">]>>>;
    }, z.core.$strict>, z.ZodTransform<{
      constants: Record<string, string | number | boolean>;
      fields: ({
        type: "text";
        maxLength: number;
        key: string;
        label: string;
        isRequired: boolean;
        placeholder?: string | undefined;
        pattern?: string | undefined;
        patternMessage?: string | undefined;
        minLength?: number | undefined;
        default?: string | undefined;
        use?: "host" | "port" | "latitude" | "longitude" | "password" | "username" | "token" | "apiKey" | "serial" | "unitId" | undefined;
        help?: string | undefined;
        shownWhen?: {
          key: string;
          equals: (string | boolean)[];
        } | undefined;
        isLive?: boolean | undefined;
        isAdvanced?: boolean | undefined;
        fromAccount?: boolean | undefined;
      } | {
        type: "secret";
        maxLength: number;
        key: string;
        label: string;
        isRequired: boolean;
        pattern?: string | undefined;
        patternMessage?: string | undefined;
        minLength?: number | undefined;
        use?: "host" | "port" | "latitude" | "longitude" | "password" | "username" | "token" | "apiKey" | "serial" | "unitId" | undefined;
        help?: string | undefined;
        shownWhen?: {
          key: string;
          equals: (string | boolean)[];
        } | undefined;
        isLive?: boolean | undefined;
        isAdvanced?: boolean | undefined;
        fromAccount?: boolean | undefined;
      } | {
        type: "number";
        isInteger: boolean;
        key: string;
        label: string;
        isRequired: boolean;
        min?: number | undefined;
        max?: number | undefined;
        unit?: string | undefined;
        default?: number | undefined;
        warnBelow?: number | undefined;
        warning?: string | undefined;
        use?: "host" | "port" | "latitude" | "longitude" | "password" | "username" | "token" | "apiKey" | "serial" | "unitId" | undefined;
        help?: string | undefined;
        shownWhen?: {
          key: string;
          equals: (string | boolean)[];
        } | undefined;
        isLive?: boolean | undefined;
        isAdvanced?: boolean | undefined;
        fromAccount?: boolean | undefined;
      } | {
        type: "boolean";
        key: string;
        label: string;
        isRequired: boolean;
        default?: boolean | undefined;
        use?: "host" | "port" | "latitude" | "longitude" | "password" | "username" | "token" | "apiKey" | "serial" | "unitId" | undefined;
        help?: string | undefined;
        shownWhen?: {
          key: string;
          equals: (string | boolean)[];
        } | undefined;
        isLive?: boolean | undefined;
        isAdvanced?: boolean | undefined;
        fromAccount?: boolean | undefined;
      } | {
        type: "choice";
        choices: {
          value: string;
          label: string;
        }[];
        key: string;
        label: string;
        isRequired: boolean;
        default?: string | undefined;
        use?: "host" | "port" | "latitude" | "longitude" | "password" | "username" | "token" | "apiKey" | "serial" | "unitId" | undefined;
        help?: string | undefined;
        shownWhen?: {
          key: string;
          equals: (string | boolean)[];
        } | undefined;
        isLive?: boolean | undefined;
        isAdvanced?: boolean | undefined;
        fromAccount?: boolean | undefined;
      } | {
        type: "list";
        minItems: number;
        maxItems: number;
        key: string;
        label: string;
        isRequired: boolean;
        placeholder?: string | undefined;
        pattern?: string | undefined;
        patternMessage?: string | undefined;
        use?: "host" | "port" | "latitude" | "longitude" | "password" | "username" | "token" | "apiKey" | "serial" | "unitId" | undefined;
        help?: string | undefined;
        shownWhen?: {
          key: string;
          equals: (string | boolean)[];
        } | undefined;
        isLive?: boolean | undefined;
        isAdvanced?: boolean | undefined;
        fromAccount?: boolean | undefined;
      } | {
        type: "entity";
        key: string;
        label: string;
        isRequired: boolean;
        domains?: ("number" | "image" | "light" | "switch" | "sensor" | "binary_sensor" | "cover" | "lock" | "climate" | "media_player" | "camera" | "button" | "event" | "update" | "lawn_mower" | "select" | "time" | "vacuum" | "fan" | "device_tracker" | "geo_location" | "custom" | "alias")[] | undefined;
        capabilities?: string[] | undefined;
        use?: "host" | "port" | "latitude" | "longitude" | "password" | "username" | "token" | "apiKey" | "serial" | "unitId" | undefined;
        help?: string | undefined;
        shownWhen?: {
          key: string;
          equals: (string | boolean)[];
        } | undefined;
        isLive?: boolean | undefined;
        isAdvanced?: boolean | undefined;
        fromAccount?: boolean | undefined;
      } | {
        type: "device";
        key: string;
        label: string;
        isRequired: boolean;
        vendor?: string | undefined;
        drivers?: string[] | undefined;
        models?: string[] | undefined;
        use?: "host" | "port" | "latitude" | "longitude" | "password" | "username" | "token" | "apiKey" | "serial" | "unitId" | undefined;
        help?: string | undefined;
        shownWhen?: {
          key: string;
          equals: (string | boolean)[];
        } | undefined;
        isLive?: boolean | undefined;
        isAdvanced?: boolean | undefined;
        fromAccount?: boolean | undefined;
      } | {
        type: "icon";
        key: string;
        label: string;
        isRequired: boolean;
        default?: string | undefined;
        use?: "host" | "port" | "latitude" | "longitude" | "password" | "username" | "token" | "apiKey" | "serial" | "unitId" | undefined;
        help?: string | undefined;
        shownWhen?: {
          key: string;
          equals: (string | boolean)[];
        } | undefined;
        isLive?: boolean | undefined;
        isAdvanced?: boolean | undefined;
        fromAccount?: boolean | undefined;
      })[];
    }, {
      constants: Record<string, string | number | boolean>;
      fields: ({
        key: string;
        use: "host" | "port" | "latitude" | "longitude" | "password" | "username" | "token" | "apiKey" | "serial" | "unitId";
        help?: string | undefined;
        isRequired?: boolean | undefined;
        fromAccount?: boolean | undefined;
      } | {
        type: "text";
        maxLength: number;
        key: string;
        label: string;
        isRequired: boolean;
        placeholder?: string | undefined;
        pattern?: string | undefined;
        patternMessage?: string | undefined;
        minLength?: number | undefined;
        default?: string | undefined;
        use?: "host" | "port" | "latitude" | "longitude" | "password" | "username" | "token" | "apiKey" | "serial" | "unitId" | undefined;
        help?: string | undefined;
        shownWhen?: {
          key: string;
          equals: (string | boolean)[];
        } | undefined;
        isLive?: boolean | undefined;
        isAdvanced?: boolean | undefined;
        fromAccount?: boolean | undefined;
      } | {
        type: "secret";
        maxLength: number;
        key: string;
        label: string;
        isRequired: boolean;
        pattern?: string | undefined;
        patternMessage?: string | undefined;
        minLength?: number | undefined;
        use?: "host" | "port" | "latitude" | "longitude" | "password" | "username" | "token" | "apiKey" | "serial" | "unitId" | undefined;
        help?: string | undefined;
        shownWhen?: {
          key: string;
          equals: (string | boolean)[];
        } | undefined;
        isLive?: boolean | undefined;
        isAdvanced?: boolean | undefined;
        fromAccount?: boolean | undefined;
      } | {
        type: "number";
        isInteger: boolean;
        key: string;
        label: string;
        isRequired: boolean;
        min?: number | undefined;
        max?: number | undefined;
        unit?: string | undefined;
        default?: number | undefined;
        warnBelow?: number | undefined;
        warning?: string | undefined;
        use?: "host" | "port" | "latitude" | "longitude" | "password" | "username" | "token" | "apiKey" | "serial" | "unitId" | undefined;
        help?: string | undefined;
        shownWhen?: {
          key: string;
          equals: (string | boolean)[];
        } | undefined;
        isLive?: boolean | undefined;
        isAdvanced?: boolean | undefined;
        fromAccount?: boolean | undefined;
      } | {
        type: "boolean";
        key: string;
        label: string;
        isRequired: boolean;
        default?: boolean | undefined;
        use?: "host" | "port" | "latitude" | "longitude" | "password" | "username" | "token" | "apiKey" | "serial" | "unitId" | undefined;
        help?: string | undefined;
        shownWhen?: {
          key: string;
          equals: (string | boolean)[];
        } | undefined;
        isLive?: boolean | undefined;
        isAdvanced?: boolean | undefined;
        fromAccount?: boolean | undefined;
      } | {
        type: "choice";
        choices: {
          value: string;
          label: string;
        }[];
        key: string;
        label: string;
        isRequired: boolean;
        default?: string | undefined;
        use?: "host" | "port" | "latitude" | "longitude" | "password" | "username" | "token" | "apiKey" | "serial" | "unitId" | undefined;
        help?: string | undefined;
        shownWhen?: {
          key: string;
          equals: (string | boolean)[];
        } | undefined;
        isLive?: boolean | undefined;
        isAdvanced?: boolean | undefined;
        fromAccount?: boolean | undefined;
      } | {
        type: "list";
        minItems: number;
        maxItems: number;
        key: string;
        label: string;
        isRequired: boolean;
        placeholder?: string | undefined;
        pattern?: string | undefined;
        patternMessage?: string | undefined;
        use?: "host" | "port" | "latitude" | "longitude" | "password" | "username" | "token" | "apiKey" | "serial" | "unitId" | undefined;
        help?: string | undefined;
        shownWhen?: {
          key: string;
          equals: (string | boolean)[];
        } | undefined;
        isLive?: boolean | undefined;
        isAdvanced?: boolean | undefined;
        fromAccount?: boolean | undefined;
      } | {
        type: "entity";
        key: string;
        label: string;
        isRequired: boolean;
        domains?: ("number" | "image" | "light" | "switch" | "sensor" | "binary_sensor" | "cover" | "lock" | "climate" | "media_player" | "camera" | "button" | "event" | "update" | "lawn_mower" | "select" | "time" | "vacuum" | "fan" | "device_tracker" | "geo_location" | "custom" | "alias")[] | undefined;
        capabilities?: string[] | undefined;
        use?: "host" | "port" | "latitude" | "longitude" | "password" | "username" | "token" | "apiKey" | "serial" | "unitId" | undefined;
        help?: string | undefined;
        shownWhen?: {
          key: string;
          equals: (string | boolean)[];
        } | undefined;
        isLive?: boolean | undefined;
        isAdvanced?: boolean | undefined;
        fromAccount?: boolean | undefined;
      } | {
        type: "device";
        key: string;
        label: string;
        isRequired: boolean;
        vendor?: string | undefined;
        drivers?: string[] | undefined;
        models?: string[] | undefined;
        use?: "host" | "port" | "latitude" | "longitude" | "password" | "username" | "token" | "apiKey" | "serial" | "unitId" | undefined;
        help?: string | undefined;
        shownWhen?: {
          key: string;
          equals: (string | boolean)[];
        } | undefined;
        isLive?: boolean | undefined;
        isAdvanced?: boolean | undefined;
        fromAccount?: boolean | undefined;
      } | {
        type: "icon";
        key: string;
        label: string;
        isRequired: boolean;
        default?: string | undefined;
        use?: "host" | "port" | "latitude" | "longitude" | "password" | "username" | "token" | "apiKey" | "serial" | "unitId" | undefined;
        help?: string | undefined;
        shownWhen?: {
          key: string;
          equals: (string | boolean)[];
        } | undefined;
        isLive?: boolean | undefined;
        isAdvanced?: boolean | undefined;
        fromAccount?: boolean | undefined;
      })[];
    }>>;
    identity: z.ZodString;
    module: z.ZodString;
  }, z.core.$strict>;
  readonly connection: z.ZodDiscriminatedUnion<[z.ZodObject<{
    children: z.ZodOptional<z.ZodObject<{
      find: z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
        mdns: z.ZodString;
        identity: z.ZodOptional<z.ZodObject<{
          model: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
          externalId: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
          name: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
          swVersion: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
          hwVersion: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
          manufacturer: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
          mac: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
          serialNumber: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
          parent: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
          auth: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        }, z.core.$strict>>;
      }, z.core.$strict>, z.ZodObject<{
        module: z.ZodString;
        lan: z.ZodDefault<z.ZodBoolean>;
      }, z.core.$strict>]>>;
      drivers: z.ZodOptional<z.ZodArray<z.ZodString>>;
    }, z.core.$strict>>;
    find: z.ZodDefault<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
      mdns: z.ZodString;
      identity: z.ZodOptional<z.ZodObject<{
        model: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        externalId: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        name: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        swVersion: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        hwVersion: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        manufacturer: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        mac: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        serialNumber: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        parent: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        auth: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
      }, z.core.$strict>>;
    }, z.core.$strict>, z.ZodObject<{
      module: z.ZodString;
      lan: z.ZodDefault<z.ZodBoolean>;
    }, z.core.$strict>]>>>;
    identify: z.ZodOptional<z.ZodUnion<readonly [z.ZodObject<{
      probe: z.ZodOptional<z.ZodObject<{
        transport: z.ZodString;
        op: z.ZodString;
        args: z.ZodDefault<z.ZodType<JsonObject, unknown, z.core.$ZodTypeInternals<JsonObject, unknown>>>;
        timeoutMs: z.ZodOptional<z.ZodInt>;
      }, z.core.$strict>>;
      match: z.ZodDefault<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
        path: z.ZodString;
        equals: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        exists: z.ZodLiteral<true>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        oneOf: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        startsWith: z.ZodString;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        endsWith: z.ZodString;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        contains: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        min: z.ZodOptional<z.ZodNumber>;
        max: z.ZodOptional<z.ZodNumber>;
      }, z.core.$strict>]>>>;
      identity: z.ZodDefault<z.ZodObject<{
        model: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        externalId: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        name: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        swVersion: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        hwVersion: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        manufacturer: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        mac: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        serialNumber: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        parent: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        auth: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
      }, z.core.$strict>>;
      ask: z.ZodOptional<z.ZodArray<z.ZodObject<{
        when: z.ZodUnion<readonly [z.ZodObject<{
          path: z.ZodString;
          equals: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>;
        }, z.core.$strict>, z.ZodObject<{
          path: z.ZodString;
          exists: z.ZodLiteral<true>;
        }, z.core.$strict>, z.ZodObject<{
          path: z.ZodString;
          oneOf: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>;
        }, z.core.$strict>, z.ZodObject<{
          path: z.ZodString;
          startsWith: z.ZodString;
        }, z.core.$strict>, z.ZodObject<{
          path: z.ZodString;
          endsWith: z.ZodString;
        }, z.core.$strict>, z.ZodObject<{
          path: z.ZodString;
          contains: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>;
        }, z.core.$strict>, z.ZodObject<{
          path: z.ZodString;
          min: z.ZodOptional<z.ZodNumber>;
          max: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strict>]>;
        fields: z.ZodArray<z.ZodString>;
        message: z.ZodString;
      }, z.core.$strict>>>;
    }, z.core.$strict>, z.ZodObject<{
      module: z.ZodString;
    }, z.core.$strict>]>>;
    transports: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
      name: z.ZodString;
      module: z.ZodString;
      wires: z.ZodOptional<z.ZodArray<z.ZodEnum<{
        udp: "udp";
        serial: "serial";
        matter: "matter";
        ir: "ir";
        mqtt: "mqtt";
        modbus: "modbus";
        http: "http";
        ble: "ble";
        zigbee: "zigbee";
        thread: "thread";
      }>>>;
    }, z.core.$strict>]>>;
    streams: z.ZodDefault<z.ZodArray<z.ZodObject<{
      name: z.ZodString;
      module: z.ZodString;
    }, z.core.$strict>>>;
    kind: z.ZodLiteral<"device">;
    id: z.ZodString;
    name: z.ZodOptional<z.ZodString>;
    isAddable: z.ZodDefault<z.ZodBoolean>;
    fields: z.ZodDefault<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
      key: z.ZodString;
      use: z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodDiscriminatedUnion<[z.ZodObject<{
      type: z.ZodLiteral<"text">;
      placeholder: z.ZodOptional<z.ZodString>;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      minLength: z.ZodOptional<z.ZodInt>;
      maxLength: z.ZodDefault<z.ZodInt>;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"secret">;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      minLength: z.ZodOptional<z.ZodInt>;
      maxLength: z.ZodDefault<z.ZodInt>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"number">;
      min: z.ZodOptional<z.ZodNumber>;
      max: z.ZodOptional<z.ZodNumber>;
      isInteger: z.ZodDefault<z.ZodBoolean>;
      unit: z.ZodOptional<z.ZodString>;
      default: z.ZodOptional<z.ZodNumber>;
      warnBelow: z.ZodOptional<z.ZodNumber>;
      warning: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"boolean">;
      default: z.ZodOptional<z.ZodBoolean>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"choice">;
      choices: z.ZodArray<z.ZodObject<{
        value: z.ZodString;
        label: z.ZodString;
      }, z.core.$strict>>;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"list">;
      placeholder: z.ZodOptional<z.ZodString>;
      minItems: z.ZodDefault<z.ZodInt>;
      maxItems: z.ZodDefault<z.ZodInt>;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"entity">;
      domains: z.ZodOptional<z.ZodArray<z.ZodEnum<{
        number: "number";
        light: "light";
        switch: "switch";
        sensor: "sensor";
        binary_sensor: "binary_sensor";
        cover: "cover";
        lock: "lock";
        climate: "climate";
        media_player: "media_player";
        camera: "camera";
        button: "button";
        event: "event";
        update: "update";
        lawn_mower: "lawn_mower";
        select: "select";
        time: "time";
        vacuum: "vacuum";
        fan: "fan";
        device_tracker: "device_tracker";
        geo_location: "geo_location";
        image: "image";
        custom: "custom";
        alias: "alias";
      }>>>;
      capabilities: z.ZodOptional<z.ZodArray<z.ZodString>>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"device">;
      vendor: z.ZodOptional<z.ZodString>;
      drivers: z.ZodOptional<z.ZodArray<z.ZodString>>;
      models: z.ZodOptional<z.ZodArray<z.ZodString>>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"icon">;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>], "type">]>>>;
    constants: z.ZodDefault<z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>>;
    account: z.ZodOptional<z.ZodEnum<{
      optional: "optional";
      required: "required";
    }>>;
    adopt: z.ZodDefault<z.ZodUnion<readonly [z.ZodEnum<{
      owner: "owner";
      automatic: "automatic";
    }>, z.ZodObject<{
      module: z.ZodString;
    }, z.core.$strict>]>>;
  }, z.core.$strict>, z.ZodObject<{
    children: z.ZodObject<{
      find: z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
        mdns: z.ZodString;
        identity: z.ZodOptional<z.ZodObject<{
          model: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
          externalId: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
          name: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
          swVersion: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
          hwVersion: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
          manufacturer: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
          mac: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
          serialNumber: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
          parent: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
          auth: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        }, z.core.$strict>>;
      }, z.core.$strict>, z.ZodObject<{
        module: z.ZodString;
        lan: z.ZodDefault<z.ZodBoolean>;
      }, z.core.$strict>]>>;
      drivers: z.ZodOptional<z.ZodArray<z.ZodString>>;
    }, z.core.$strict>;
    pairing: z.ZodOptional<z.ZodObject<{
      driver: z.ZodString;
      open: z.ZodString;
      close: z.ZodString;
      state: z.ZodString;
    }, z.core.$strict>>;
    find: z.ZodDefault<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
      mdns: z.ZodString;
      identity: z.ZodOptional<z.ZodObject<{
        model: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        externalId: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        name: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        swVersion: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        hwVersion: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        manufacturer: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        mac: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        serialNumber: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        parent: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        auth: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
      }, z.core.$strict>>;
    }, z.core.$strict>, z.ZodObject<{
      module: z.ZodString;
      lan: z.ZodDefault<z.ZodBoolean>;
    }, z.core.$strict>]>>>;
    identify: z.ZodOptional<z.ZodUnion<readonly [z.ZodObject<{
      probe: z.ZodOptional<z.ZodObject<{
        transport: z.ZodString;
        op: z.ZodString;
        args: z.ZodDefault<z.ZodType<JsonObject, unknown, z.core.$ZodTypeInternals<JsonObject, unknown>>>;
        timeoutMs: z.ZodOptional<z.ZodInt>;
      }, z.core.$strict>>;
      match: z.ZodDefault<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
        path: z.ZodString;
        equals: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        exists: z.ZodLiteral<true>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        oneOf: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        startsWith: z.ZodString;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        endsWith: z.ZodString;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        contains: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        min: z.ZodOptional<z.ZodNumber>;
        max: z.ZodOptional<z.ZodNumber>;
      }, z.core.$strict>]>>>;
      identity: z.ZodDefault<z.ZodObject<{
        model: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        externalId: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        name: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        swVersion: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        hwVersion: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        manufacturer: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        mac: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        serialNumber: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        parent: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        auth: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
      }, z.core.$strict>>;
      ask: z.ZodOptional<z.ZodArray<z.ZodObject<{
        when: z.ZodUnion<readonly [z.ZodObject<{
          path: z.ZodString;
          equals: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>;
        }, z.core.$strict>, z.ZodObject<{
          path: z.ZodString;
          exists: z.ZodLiteral<true>;
        }, z.core.$strict>, z.ZodObject<{
          path: z.ZodString;
          oneOf: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>;
        }, z.core.$strict>, z.ZodObject<{
          path: z.ZodString;
          startsWith: z.ZodString;
        }, z.core.$strict>, z.ZodObject<{
          path: z.ZodString;
          endsWith: z.ZodString;
        }, z.core.$strict>, z.ZodObject<{
          path: z.ZodString;
          contains: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>;
        }, z.core.$strict>, z.ZodObject<{
          path: z.ZodString;
          min: z.ZodOptional<z.ZodNumber>;
          max: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strict>]>;
        fields: z.ZodArray<z.ZodString>;
        message: z.ZodString;
      }, z.core.$strict>>>;
    }, z.core.$strict>, z.ZodObject<{
      module: z.ZodString;
    }, z.core.$strict>]>>;
    transports: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
      name: z.ZodString;
      module: z.ZodString;
      wires: z.ZodOptional<z.ZodArray<z.ZodEnum<{
        udp: "udp";
        serial: "serial";
        matter: "matter";
        ir: "ir";
        mqtt: "mqtt";
        modbus: "modbus";
        http: "http";
        ble: "ble";
        zigbee: "zigbee";
        thread: "thread";
      }>>>;
    }, z.core.$strict>]>>;
    streams: z.ZodDefault<z.ZodArray<z.ZodObject<{
      name: z.ZodString;
      module: z.ZodString;
    }, z.core.$strict>>>;
    kind: z.ZodLiteral<"gateway">;
    id: z.ZodString;
    name: z.ZodOptional<z.ZodString>;
    isAddable: z.ZodDefault<z.ZodBoolean>;
    fields: z.ZodDefault<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
      key: z.ZodString;
      use: z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodDiscriminatedUnion<[z.ZodObject<{
      type: z.ZodLiteral<"text">;
      placeholder: z.ZodOptional<z.ZodString>;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      minLength: z.ZodOptional<z.ZodInt>;
      maxLength: z.ZodDefault<z.ZodInt>;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"secret">;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      minLength: z.ZodOptional<z.ZodInt>;
      maxLength: z.ZodDefault<z.ZodInt>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"number">;
      min: z.ZodOptional<z.ZodNumber>;
      max: z.ZodOptional<z.ZodNumber>;
      isInteger: z.ZodDefault<z.ZodBoolean>;
      unit: z.ZodOptional<z.ZodString>;
      default: z.ZodOptional<z.ZodNumber>;
      warnBelow: z.ZodOptional<z.ZodNumber>;
      warning: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"boolean">;
      default: z.ZodOptional<z.ZodBoolean>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"choice">;
      choices: z.ZodArray<z.ZodObject<{
        value: z.ZodString;
        label: z.ZodString;
      }, z.core.$strict>>;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"list">;
      placeholder: z.ZodOptional<z.ZodString>;
      minItems: z.ZodDefault<z.ZodInt>;
      maxItems: z.ZodDefault<z.ZodInt>;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"entity">;
      domains: z.ZodOptional<z.ZodArray<z.ZodEnum<{
        number: "number";
        light: "light";
        switch: "switch";
        sensor: "sensor";
        binary_sensor: "binary_sensor";
        cover: "cover";
        lock: "lock";
        climate: "climate";
        media_player: "media_player";
        camera: "camera";
        button: "button";
        event: "event";
        update: "update";
        lawn_mower: "lawn_mower";
        select: "select";
        time: "time";
        vacuum: "vacuum";
        fan: "fan";
        device_tracker: "device_tracker";
        geo_location: "geo_location";
        image: "image";
        custom: "custom";
        alias: "alias";
      }>>>;
      capabilities: z.ZodOptional<z.ZodArray<z.ZodString>>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"device">;
      vendor: z.ZodOptional<z.ZodString>;
      drivers: z.ZodOptional<z.ZodArray<z.ZodString>>;
      models: z.ZodOptional<z.ZodArray<z.ZodString>>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"icon">;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>], "type">]>>>;
    constants: z.ZodDefault<z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>>;
    account: z.ZodOptional<z.ZodEnum<{
      optional: "optional";
      required: "required";
    }>>;
    adopt: z.ZodDefault<z.ZodUnion<readonly [z.ZodEnum<{
      owner: "owner";
      automatic: "automatic";
    }>, z.ZodObject<{
      module: z.ZodString;
    }, z.core.$strict>]>>;
  }, z.core.$strict>, z.ZodObject<{
    transports: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
      name: z.ZodString;
      module: z.ZodString;
      wires: z.ZodOptional<z.ZodArray<z.ZodEnum<{
        udp: "udp";
        serial: "serial";
        matter: "matter";
        ir: "ir";
        mqtt: "mqtt";
        modbus: "modbus";
        http: "http";
        ble: "ble";
        zigbee: "zigbee";
        thread: "thread";
      }>>>;
    }, z.core.$strict>]>>;
    streams: z.ZodDefault<z.ZodArray<z.ZodObject<{
      name: z.ZodString;
      module: z.ZodString;
    }, z.core.$strict>>>;
    kind: z.ZodLiteral<"service">;
    id: z.ZodString;
    name: z.ZodOptional<z.ZodString>;
    isAddable: z.ZodDefault<z.ZodBoolean>;
    fields: z.ZodDefault<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
      key: z.ZodString;
      use: z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodDiscriminatedUnion<[z.ZodObject<{
      type: z.ZodLiteral<"text">;
      placeholder: z.ZodOptional<z.ZodString>;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      minLength: z.ZodOptional<z.ZodInt>;
      maxLength: z.ZodDefault<z.ZodInt>;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"secret">;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      minLength: z.ZodOptional<z.ZodInt>;
      maxLength: z.ZodDefault<z.ZodInt>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"number">;
      min: z.ZodOptional<z.ZodNumber>;
      max: z.ZodOptional<z.ZodNumber>;
      isInteger: z.ZodDefault<z.ZodBoolean>;
      unit: z.ZodOptional<z.ZodString>;
      default: z.ZodOptional<z.ZodNumber>;
      warnBelow: z.ZodOptional<z.ZodNumber>;
      warning: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"boolean">;
      default: z.ZodOptional<z.ZodBoolean>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"choice">;
      choices: z.ZodArray<z.ZodObject<{
        value: z.ZodString;
        label: z.ZodString;
      }, z.core.$strict>>;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"list">;
      placeholder: z.ZodOptional<z.ZodString>;
      minItems: z.ZodDefault<z.ZodInt>;
      maxItems: z.ZodDefault<z.ZodInt>;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"entity">;
      domains: z.ZodOptional<z.ZodArray<z.ZodEnum<{
        number: "number";
        light: "light";
        switch: "switch";
        sensor: "sensor";
        binary_sensor: "binary_sensor";
        cover: "cover";
        lock: "lock";
        climate: "climate";
        media_player: "media_player";
        camera: "camera";
        button: "button";
        event: "event";
        update: "update";
        lawn_mower: "lawn_mower";
        select: "select";
        time: "time";
        vacuum: "vacuum";
        fan: "fan";
        device_tracker: "device_tracker";
        geo_location: "geo_location";
        image: "image";
        custom: "custom";
        alias: "alias";
      }>>>;
      capabilities: z.ZodOptional<z.ZodArray<z.ZodString>>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"device">;
      vendor: z.ZodOptional<z.ZodString>;
      drivers: z.ZodOptional<z.ZodArray<z.ZodString>>;
      models: z.ZodOptional<z.ZodArray<z.ZodString>>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"icon">;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>], "type">]>>>;
    constants: z.ZodDefault<z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>>;
    account: z.ZodOptional<z.ZodEnum<{
      optional: "optional";
      required: "required";
    }>>;
    adopt: z.ZodDefault<z.ZodUnion<readonly [z.ZodEnum<{
      owner: "owner";
      automatic: "automatic";
    }>, z.ZodObject<{
      module: z.ZodString;
    }, z.core.$strict>]>>;
  }, z.core.$strict>, z.ZodObject<{
    find: z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
      mdns: z.ZodString;
      identity: z.ZodOptional<z.ZodObject<{
        model: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        externalId: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        name: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        swVersion: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        hwVersion: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        manufacturer: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        mac: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        serialNumber: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        parent: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
        auth: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
      }, z.core.$strict>>;
    }, z.core.$strict>, z.ZodObject<{
      module: z.ZodString;
      lan: z.ZodDefault<z.ZodBoolean>;
    }, z.core.$strict>]>>;
    transports: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
      name: z.ZodString;
      module: z.ZodString;
      wires: z.ZodOptional<z.ZodArray<z.ZodEnum<{
        udp: "udp";
        serial: "serial";
        matter: "matter";
        ir: "ir";
        mqtt: "mqtt";
        modbus: "modbus";
        http: "http";
        ble: "ble";
        zigbee: "zigbee";
        thread: "thread";
      }>>>;
    }, z.core.$strict>]>>;
    streams: z.ZodDefault<z.ZodArray<z.ZodObject<{
      name: z.ZodString;
      module: z.ZodString;
    }, z.core.$strict>>>;
    kind: z.ZodLiteral<"cloud">;
    id: z.ZodString;
    name: z.ZodOptional<z.ZodString>;
    isAddable: z.ZodDefault<z.ZodBoolean>;
    fields: z.ZodDefault<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
      key: z.ZodString;
      use: z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodDiscriminatedUnion<[z.ZodObject<{
      type: z.ZodLiteral<"text">;
      placeholder: z.ZodOptional<z.ZodString>;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      minLength: z.ZodOptional<z.ZodInt>;
      maxLength: z.ZodDefault<z.ZodInt>;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"secret">;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      minLength: z.ZodOptional<z.ZodInt>;
      maxLength: z.ZodDefault<z.ZodInt>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"number">;
      min: z.ZodOptional<z.ZodNumber>;
      max: z.ZodOptional<z.ZodNumber>;
      isInteger: z.ZodDefault<z.ZodBoolean>;
      unit: z.ZodOptional<z.ZodString>;
      default: z.ZodOptional<z.ZodNumber>;
      warnBelow: z.ZodOptional<z.ZodNumber>;
      warning: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"boolean">;
      default: z.ZodOptional<z.ZodBoolean>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"choice">;
      choices: z.ZodArray<z.ZodObject<{
        value: z.ZodString;
        label: z.ZodString;
      }, z.core.$strict>>;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"list">;
      placeholder: z.ZodOptional<z.ZodString>;
      minItems: z.ZodDefault<z.ZodInt>;
      maxItems: z.ZodDefault<z.ZodInt>;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"entity">;
      domains: z.ZodOptional<z.ZodArray<z.ZodEnum<{
        number: "number";
        light: "light";
        switch: "switch";
        sensor: "sensor";
        binary_sensor: "binary_sensor";
        cover: "cover";
        lock: "lock";
        climate: "climate";
        media_player: "media_player";
        camera: "camera";
        button: "button";
        event: "event";
        update: "update";
        lawn_mower: "lawn_mower";
        select: "select";
        time: "time";
        vacuum: "vacuum";
        fan: "fan";
        device_tracker: "device_tracker";
        geo_location: "geo_location";
        image: "image";
        custom: "custom";
        alias: "alias";
      }>>>;
      capabilities: z.ZodOptional<z.ZodArray<z.ZodString>>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"device">;
      vendor: z.ZodOptional<z.ZodString>;
      drivers: z.ZodOptional<z.ZodArray<z.ZodString>>;
      models: z.ZodOptional<z.ZodArray<z.ZodString>>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"icon">;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>], "type">]>>>;
    constants: z.ZodDefault<z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>>;
    account: z.ZodOptional<z.ZodEnum<{
      optional: "optional";
      required: "required";
    }>>;
    adopt: z.ZodDefault<z.ZodUnion<readonly [z.ZodEnum<{
      owner: "owner";
      automatic: "automatic";
    }>, z.ZodObject<{
      module: z.ZodString;
    }, z.core.$strict>]>>;
  }, z.core.$strict>, z.ZodDiscriminatedUnion<readonly [z.ZodObject<{
    kind: z.ZodLiteral<"broker">;
    use: z.ZodLiteral<"matter">;
    match: z.ZodObject<{
      match: z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
        path: z.ZodString;
        equals: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        exists: z.ZodLiteral<true>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        oneOf: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        startsWith: z.ZodString;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        endsWith: z.ZodString;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        contains: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        min: z.ZodOptional<z.ZodNumber>;
        max: z.ZodOptional<z.ZodNumber>;
      }, z.core.$strict>]>>;
      model: z.ZodDefault<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
    }, z.core.$strict>;
    id: z.ZodString;
    name: z.ZodOptional<z.ZodString>;
    isAddable: z.ZodDefault<z.ZodBoolean>;
    fields: z.ZodDefault<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
      key: z.ZodString;
      use: z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodDiscriminatedUnion<[z.ZodObject<{
      type: z.ZodLiteral<"text">;
      placeholder: z.ZodOptional<z.ZodString>;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      minLength: z.ZodOptional<z.ZodInt>;
      maxLength: z.ZodDefault<z.ZodInt>;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"secret">;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      minLength: z.ZodOptional<z.ZodInt>;
      maxLength: z.ZodDefault<z.ZodInt>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"number">;
      min: z.ZodOptional<z.ZodNumber>;
      max: z.ZodOptional<z.ZodNumber>;
      isInteger: z.ZodDefault<z.ZodBoolean>;
      unit: z.ZodOptional<z.ZodString>;
      default: z.ZodOptional<z.ZodNumber>;
      warnBelow: z.ZodOptional<z.ZodNumber>;
      warning: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"boolean">;
      default: z.ZodOptional<z.ZodBoolean>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"choice">;
      choices: z.ZodArray<z.ZodObject<{
        value: z.ZodString;
        label: z.ZodString;
      }, z.core.$strict>>;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"list">;
      placeholder: z.ZodOptional<z.ZodString>;
      minItems: z.ZodDefault<z.ZodInt>;
      maxItems: z.ZodDefault<z.ZodInt>;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"entity">;
      domains: z.ZodOptional<z.ZodArray<z.ZodEnum<{
        number: "number";
        light: "light";
        switch: "switch";
        sensor: "sensor";
        binary_sensor: "binary_sensor";
        cover: "cover";
        lock: "lock";
        climate: "climate";
        media_player: "media_player";
        camera: "camera";
        button: "button";
        event: "event";
        update: "update";
        lawn_mower: "lawn_mower";
        select: "select";
        time: "time";
        vacuum: "vacuum";
        fan: "fan";
        device_tracker: "device_tracker";
        geo_location: "geo_location";
        image: "image";
        custom: "custom";
        alias: "alias";
      }>>>;
      capabilities: z.ZodOptional<z.ZodArray<z.ZodString>>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"device">;
      vendor: z.ZodOptional<z.ZodString>;
      drivers: z.ZodOptional<z.ZodArray<z.ZodString>>;
      models: z.ZodOptional<z.ZodArray<z.ZodString>>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"icon">;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>], "type">]>>>;
    constants: z.ZodDefault<z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>>;
    account: z.ZodOptional<z.ZodEnum<{
      optional: "optional";
      required: "required";
    }>>;
    adopt: z.ZodDefault<z.ZodUnion<readonly [z.ZodEnum<{
      owner: "owner";
      automatic: "automatic";
    }>, z.ZodObject<{
      module: z.ZodString;
    }, z.core.$strict>]>>;
  }, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"broker">;
    use: z.ZodLiteral<"mqtt">;
    match: z.ZodObject<{
      match: z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
        path: z.ZodString;
        equals: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        exists: z.ZodLiteral<true>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        oneOf: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        startsWith: z.ZodString;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        endsWith: z.ZodString;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        contains: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        min: z.ZodOptional<z.ZodNumber>;
        max: z.ZodOptional<z.ZodNumber>;
      }, z.core.$strict>]>>;
      model: z.ZodDefault<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
    }, z.core.$strict>;
    id: z.ZodString;
    name: z.ZodOptional<z.ZodString>;
    isAddable: z.ZodDefault<z.ZodBoolean>;
    fields: z.ZodDefault<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
      key: z.ZodString;
      use: z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodDiscriminatedUnion<[z.ZodObject<{
      type: z.ZodLiteral<"text">;
      placeholder: z.ZodOptional<z.ZodString>;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      minLength: z.ZodOptional<z.ZodInt>;
      maxLength: z.ZodDefault<z.ZodInt>;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"secret">;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      minLength: z.ZodOptional<z.ZodInt>;
      maxLength: z.ZodDefault<z.ZodInt>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"number">;
      min: z.ZodOptional<z.ZodNumber>;
      max: z.ZodOptional<z.ZodNumber>;
      isInteger: z.ZodDefault<z.ZodBoolean>;
      unit: z.ZodOptional<z.ZodString>;
      default: z.ZodOptional<z.ZodNumber>;
      warnBelow: z.ZodOptional<z.ZodNumber>;
      warning: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"boolean">;
      default: z.ZodOptional<z.ZodBoolean>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"choice">;
      choices: z.ZodArray<z.ZodObject<{
        value: z.ZodString;
        label: z.ZodString;
      }, z.core.$strict>>;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"list">;
      placeholder: z.ZodOptional<z.ZodString>;
      minItems: z.ZodDefault<z.ZodInt>;
      maxItems: z.ZodDefault<z.ZodInt>;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"entity">;
      domains: z.ZodOptional<z.ZodArray<z.ZodEnum<{
        number: "number";
        light: "light";
        switch: "switch";
        sensor: "sensor";
        binary_sensor: "binary_sensor";
        cover: "cover";
        lock: "lock";
        climate: "climate";
        media_player: "media_player";
        camera: "camera";
        button: "button";
        event: "event";
        update: "update";
        lawn_mower: "lawn_mower";
        select: "select";
        time: "time";
        vacuum: "vacuum";
        fan: "fan";
        device_tracker: "device_tracker";
        geo_location: "geo_location";
        image: "image";
        custom: "custom";
        alias: "alias";
      }>>>;
      capabilities: z.ZodOptional<z.ZodArray<z.ZodString>>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"device">;
      vendor: z.ZodOptional<z.ZodString>;
      drivers: z.ZodOptional<z.ZodArray<z.ZodString>>;
      models: z.ZodOptional<z.ZodArray<z.ZodString>>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"icon">;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>], "type">]>>>;
    constants: z.ZodDefault<z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>>;
    account: z.ZodOptional<z.ZodEnum<{
      optional: "optional";
      required: "required";
    }>>;
    adopt: z.ZodDefault<z.ZodUnion<readonly [z.ZodEnum<{
      owner: "owner";
      automatic: "automatic";
    }>, z.ZodObject<{
      module: z.ZodString;
    }, z.core.$strict>]>>;
  }, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"broker">;
    use: z.ZodLiteral<"modbus">;
    match: z.ZodObject<{
      match: z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
        path: z.ZodString;
        equals: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        exists: z.ZodLiteral<true>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        oneOf: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        startsWith: z.ZodString;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        endsWith: z.ZodString;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        contains: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        min: z.ZodOptional<z.ZodNumber>;
        max: z.ZodOptional<z.ZodNumber>;
      }, z.core.$strict>]>>;
      model: z.ZodDefault<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
      unitId: z.ZodDefault<z.ZodInt>;
      read: z.ZodDefault<z.ZodRecord<z.ZodString, z.ZodObject<{
        function: z.ZodUnion<readonly [z.ZodLiteral<1>, z.ZodLiteral<2>, z.ZodLiteral<3>, z.ZodLiteral<4>]>;
        address: z.ZodUnion<readonly [z.ZodInt, z.ZodString]>;
        type: z.ZodOptional<z.ZodEnum<{
          string: "string";
          u16: "u16";
          s16: "s16";
          u32: "u32";
          s32: "s32";
          f32: "f32";
        }>>;
        count: z.ZodOptional<z.ZodInt>;
        bit: z.ZodOptional<z.ZodInt>;
        scale: z.ZodOptional<z.ZodNumber>;
        unit: z.ZodOptional<z.ZodString>;
        options: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
      }, z.core.$strict>>>;
    }, z.core.$strict>;
    id: z.ZodString;
    name: z.ZodOptional<z.ZodString>;
    isAddable: z.ZodDefault<z.ZodBoolean>;
    fields: z.ZodDefault<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
      key: z.ZodString;
      use: z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodDiscriminatedUnion<[z.ZodObject<{
      type: z.ZodLiteral<"text">;
      placeholder: z.ZodOptional<z.ZodString>;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      minLength: z.ZodOptional<z.ZodInt>;
      maxLength: z.ZodDefault<z.ZodInt>;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"secret">;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      minLength: z.ZodOptional<z.ZodInt>;
      maxLength: z.ZodDefault<z.ZodInt>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"number">;
      min: z.ZodOptional<z.ZodNumber>;
      max: z.ZodOptional<z.ZodNumber>;
      isInteger: z.ZodDefault<z.ZodBoolean>;
      unit: z.ZodOptional<z.ZodString>;
      default: z.ZodOptional<z.ZodNumber>;
      warnBelow: z.ZodOptional<z.ZodNumber>;
      warning: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"boolean">;
      default: z.ZodOptional<z.ZodBoolean>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"choice">;
      choices: z.ZodArray<z.ZodObject<{
        value: z.ZodString;
        label: z.ZodString;
      }, z.core.$strict>>;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"list">;
      placeholder: z.ZodOptional<z.ZodString>;
      minItems: z.ZodDefault<z.ZodInt>;
      maxItems: z.ZodDefault<z.ZodInt>;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"entity">;
      domains: z.ZodOptional<z.ZodArray<z.ZodEnum<{
        number: "number";
        light: "light";
        switch: "switch";
        sensor: "sensor";
        binary_sensor: "binary_sensor";
        cover: "cover";
        lock: "lock";
        climate: "climate";
        media_player: "media_player";
        camera: "camera";
        button: "button";
        event: "event";
        update: "update";
        lawn_mower: "lawn_mower";
        select: "select";
        time: "time";
        vacuum: "vacuum";
        fan: "fan";
        device_tracker: "device_tracker";
        geo_location: "geo_location";
        image: "image";
        custom: "custom";
        alias: "alias";
      }>>>;
      capabilities: z.ZodOptional<z.ZodArray<z.ZodString>>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"device">;
      vendor: z.ZodOptional<z.ZodString>;
      drivers: z.ZodOptional<z.ZodArray<z.ZodString>>;
      models: z.ZodOptional<z.ZodArray<z.ZodString>>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"icon">;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>], "type">]>>>;
    constants: z.ZodDefault<z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>>;
    account: z.ZodOptional<z.ZodEnum<{
      optional: "optional";
      required: "required";
    }>>;
    adopt: z.ZodDefault<z.ZodUnion<readonly [z.ZodEnum<{
      owner: "owner";
      automatic: "automatic";
    }>, z.ZodObject<{
      module: z.ZodString;
    }, z.core.$strict>]>>;
  }, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"broker">;
    use: z.ZodLiteral<"serial">;
    match: z.ZodObject<{
      match: z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
        path: z.ZodString;
        equals: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        exists: z.ZodLiteral<true>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        oneOf: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        startsWith: z.ZodString;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        endsWith: z.ZodString;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        contains: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        min: z.ZodOptional<z.ZodNumber>;
        max: z.ZodOptional<z.ZodNumber>;
      }, z.core.$strict>]>>;
      model: z.ZodDefault<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
    }, z.core.$strict>;
    transports: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
      name: z.ZodString;
      module: z.ZodString;
      wires: z.ZodOptional<z.ZodArray<z.ZodEnum<{
        udp: "udp";
        serial: "serial";
        matter: "matter";
        ir: "ir";
        mqtt: "mqtt";
        modbus: "modbus";
        http: "http";
        ble: "ble";
        zigbee: "zigbee";
        thread: "thread";
      }>>>;
    }, z.core.$strict>]>>;
    id: z.ZodString;
    name: z.ZodOptional<z.ZodString>;
    isAddable: z.ZodDefault<z.ZodBoolean>;
    fields: z.ZodDefault<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
      key: z.ZodString;
      use: z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodDiscriminatedUnion<[z.ZodObject<{
      type: z.ZodLiteral<"text">;
      placeholder: z.ZodOptional<z.ZodString>;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      minLength: z.ZodOptional<z.ZodInt>;
      maxLength: z.ZodDefault<z.ZodInt>;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"secret">;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      minLength: z.ZodOptional<z.ZodInt>;
      maxLength: z.ZodDefault<z.ZodInt>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"number">;
      min: z.ZodOptional<z.ZodNumber>;
      max: z.ZodOptional<z.ZodNumber>;
      isInteger: z.ZodDefault<z.ZodBoolean>;
      unit: z.ZodOptional<z.ZodString>;
      default: z.ZodOptional<z.ZodNumber>;
      warnBelow: z.ZodOptional<z.ZodNumber>;
      warning: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"boolean">;
      default: z.ZodOptional<z.ZodBoolean>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"choice">;
      choices: z.ZodArray<z.ZodObject<{
        value: z.ZodString;
        label: z.ZodString;
      }, z.core.$strict>>;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"list">;
      placeholder: z.ZodOptional<z.ZodString>;
      minItems: z.ZodDefault<z.ZodInt>;
      maxItems: z.ZodDefault<z.ZodInt>;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"entity">;
      domains: z.ZodOptional<z.ZodArray<z.ZodEnum<{
        number: "number";
        light: "light";
        switch: "switch";
        sensor: "sensor";
        binary_sensor: "binary_sensor";
        cover: "cover";
        lock: "lock";
        climate: "climate";
        media_player: "media_player";
        camera: "camera";
        button: "button";
        event: "event";
        update: "update";
        lawn_mower: "lawn_mower";
        select: "select";
        time: "time";
        vacuum: "vacuum";
        fan: "fan";
        device_tracker: "device_tracker";
        geo_location: "geo_location";
        image: "image";
        custom: "custom";
        alias: "alias";
      }>>>;
      capabilities: z.ZodOptional<z.ZodArray<z.ZodString>>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"device">;
      vendor: z.ZodOptional<z.ZodString>;
      drivers: z.ZodOptional<z.ZodArray<z.ZodString>>;
      models: z.ZodOptional<z.ZodArray<z.ZodString>>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"icon">;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>], "type">]>>>;
    constants: z.ZodDefault<z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>>;
    account: z.ZodOptional<z.ZodEnum<{
      optional: "optional";
      required: "required";
    }>>;
    adopt: z.ZodDefault<z.ZodUnion<readonly [z.ZodEnum<{
      owner: "owner";
      automatic: "automatic";
    }>, z.ZodObject<{
      module: z.ZodString;
    }, z.core.$strict>]>>;
  }, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"broker">;
    use: z.ZodLiteral<"bluetooth">;
    match: z.ZodPipe<z.ZodUnion<readonly [z.ZodObject<{
      match: z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
        path: z.ZodString;
        equals: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        exists: z.ZodLiteral<true>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        oneOf: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        startsWith: z.ZodString;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        endsWith: z.ZodString;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        contains: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        min: z.ZodOptional<z.ZodNumber>;
        max: z.ZodOptional<z.ZodNumber>;
      }, z.core.$strict>]>>;
      model: z.ZodDefault<z.ZodUnion<readonly [z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
        path: z.ZodString;
        bytes: z.ZodTuple<[z.ZodInt, z.ZodInt], null>;
        mask: z.ZodOptional<z.ZodInt>;
      }, z.core.$strict>]>, z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
        path: z.ZodString;
        bytes: z.ZodTuple<[z.ZodInt, z.ZodInt], null>;
        mask: z.ZodOptional<z.ZodInt>;
      }, z.core.$strict>]>>]>>;
    }, z.core.$strict>, z.ZodArray<z.ZodObject<{
      match: z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
        path: z.ZodString;
        equals: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        exists: z.ZodLiteral<true>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        oneOf: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        startsWith: z.ZodString;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        endsWith: z.ZodString;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        contains: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        min: z.ZodOptional<z.ZodNumber>;
        max: z.ZodOptional<z.ZodNumber>;
      }, z.core.$strict>]>>;
      model: z.ZodDefault<z.ZodUnion<readonly [z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
        path: z.ZodString;
        bytes: z.ZodTuple<[z.ZodInt, z.ZodInt], null>;
        mask: z.ZodOptional<z.ZodInt>;
      }, z.core.$strict>]>, z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
        path: z.ZodString;
        bytes: z.ZodTuple<[z.ZodInt, z.ZodInt], null>;
        mask: z.ZodOptional<z.ZodInt>;
      }, z.core.$strict>]>>]>>;
    }, z.core.$strict>>]>, z.ZodTransform<{
      match: ({
        path: string;
        min?: number | undefined;
        max?: number | undefined;
      } | {
        path: string;
        equals: string | number | boolean;
      } | {
        path: string;
        exists: true;
      } | {
        path: string;
        oneOf: (string | number | boolean)[];
      } | {
        path: string;
        startsWith: string;
      } | {
        path: string;
        endsWith: string;
      } | {
        path: string;
        contains: string | number | boolean;
      })[];
      model: string | {
        path: string;
        bytes: [number, number];
        mask?: number | undefined;
      } | (string | {
        path: string;
        bytes: [number, number];
        mask?: number | undefined;
      })[];
    }[], {
      match: ({
        path: string;
        min?: number | undefined;
        max?: number | undefined;
      } | {
        path: string;
        equals: string | number | boolean;
      } | {
        path: string;
        exists: true;
      } | {
        path: string;
        oneOf: (string | number | boolean)[];
      } | {
        path: string;
        startsWith: string;
      } | {
        path: string;
        endsWith: string;
      } | {
        path: string;
        contains: string | number | boolean;
      })[];
      model: string | {
        path: string;
        bytes: [number, number];
        mask?: number | undefined;
      } | (string | {
        path: string;
        bytes: [number, number];
        mask?: number | undefined;
      })[];
    } | {
      match: ({
        path: string;
        min?: number | undefined;
        max?: number | undefined;
      } | {
        path: string;
        equals: string | number | boolean;
      } | {
        path: string;
        exists: true;
      } | {
        path: string;
        oneOf: (string | number | boolean)[];
      } | {
        path: string;
        startsWith: string;
      } | {
        path: string;
        endsWith: string;
      } | {
        path: string;
        contains: string | number | boolean;
      })[];
      model: string | {
        path: string;
        bytes: [number, number];
        mask?: number | undefined;
      } | (string | {
        path: string;
        bytes: [number, number];
        mask?: number | undefined;
      })[];
    }[]>>;
    id: z.ZodString;
    name: z.ZodOptional<z.ZodString>;
    isAddable: z.ZodDefault<z.ZodBoolean>;
    fields: z.ZodDefault<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
      key: z.ZodString;
      use: z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodDiscriminatedUnion<[z.ZodObject<{
      type: z.ZodLiteral<"text">;
      placeholder: z.ZodOptional<z.ZodString>;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      minLength: z.ZodOptional<z.ZodInt>;
      maxLength: z.ZodDefault<z.ZodInt>;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"secret">;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      minLength: z.ZodOptional<z.ZodInt>;
      maxLength: z.ZodDefault<z.ZodInt>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"number">;
      min: z.ZodOptional<z.ZodNumber>;
      max: z.ZodOptional<z.ZodNumber>;
      isInteger: z.ZodDefault<z.ZodBoolean>;
      unit: z.ZodOptional<z.ZodString>;
      default: z.ZodOptional<z.ZodNumber>;
      warnBelow: z.ZodOptional<z.ZodNumber>;
      warning: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"boolean">;
      default: z.ZodOptional<z.ZodBoolean>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"choice">;
      choices: z.ZodArray<z.ZodObject<{
        value: z.ZodString;
        label: z.ZodString;
      }, z.core.$strict>>;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"list">;
      placeholder: z.ZodOptional<z.ZodString>;
      minItems: z.ZodDefault<z.ZodInt>;
      maxItems: z.ZodDefault<z.ZodInt>;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"entity">;
      domains: z.ZodOptional<z.ZodArray<z.ZodEnum<{
        number: "number";
        light: "light";
        switch: "switch";
        sensor: "sensor";
        binary_sensor: "binary_sensor";
        cover: "cover";
        lock: "lock";
        climate: "climate";
        media_player: "media_player";
        camera: "camera";
        button: "button";
        event: "event";
        update: "update";
        lawn_mower: "lawn_mower";
        select: "select";
        time: "time";
        vacuum: "vacuum";
        fan: "fan";
        device_tracker: "device_tracker";
        geo_location: "geo_location";
        image: "image";
        custom: "custom";
        alias: "alias";
      }>>>;
      capabilities: z.ZodOptional<z.ZodArray<z.ZodString>>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"device">;
      vendor: z.ZodOptional<z.ZodString>;
      drivers: z.ZodOptional<z.ZodArray<z.ZodString>>;
      models: z.ZodOptional<z.ZodArray<z.ZodString>>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"icon">;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>], "type">]>>>;
    constants: z.ZodDefault<z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>>;
    account: z.ZodOptional<z.ZodEnum<{
      optional: "optional";
      required: "required";
    }>>;
    adopt: z.ZodDefault<z.ZodUnion<readonly [z.ZodEnum<{
      owner: "owner";
      automatic: "automatic";
    }>, z.ZodObject<{
      module: z.ZodString;
    }, z.core.$strict>]>>;
  }, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"broker">;
    use: z.ZodLiteral<"infrared">;
    id: z.ZodString;
    name: z.ZodOptional<z.ZodString>;
    isAddable: z.ZodDefault<z.ZodBoolean>;
    fields: z.ZodDefault<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
      key: z.ZodString;
      use: z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodDiscriminatedUnion<[z.ZodObject<{
      type: z.ZodLiteral<"text">;
      placeholder: z.ZodOptional<z.ZodString>;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      minLength: z.ZodOptional<z.ZodInt>;
      maxLength: z.ZodDefault<z.ZodInt>;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"secret">;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      minLength: z.ZodOptional<z.ZodInt>;
      maxLength: z.ZodDefault<z.ZodInt>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"number">;
      min: z.ZodOptional<z.ZodNumber>;
      max: z.ZodOptional<z.ZodNumber>;
      isInteger: z.ZodDefault<z.ZodBoolean>;
      unit: z.ZodOptional<z.ZodString>;
      default: z.ZodOptional<z.ZodNumber>;
      warnBelow: z.ZodOptional<z.ZodNumber>;
      warning: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"boolean">;
      default: z.ZodOptional<z.ZodBoolean>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"choice">;
      choices: z.ZodArray<z.ZodObject<{
        value: z.ZodString;
        label: z.ZodString;
      }, z.core.$strict>>;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"list">;
      placeholder: z.ZodOptional<z.ZodString>;
      minItems: z.ZodDefault<z.ZodInt>;
      maxItems: z.ZodDefault<z.ZodInt>;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"entity">;
      domains: z.ZodOptional<z.ZodArray<z.ZodEnum<{
        number: "number";
        light: "light";
        switch: "switch";
        sensor: "sensor";
        binary_sensor: "binary_sensor";
        cover: "cover";
        lock: "lock";
        climate: "climate";
        media_player: "media_player";
        camera: "camera";
        button: "button";
        event: "event";
        update: "update";
        lawn_mower: "lawn_mower";
        select: "select";
        time: "time";
        vacuum: "vacuum";
        fan: "fan";
        device_tracker: "device_tracker";
        geo_location: "geo_location";
        image: "image";
        custom: "custom";
        alias: "alias";
      }>>>;
      capabilities: z.ZodOptional<z.ZodArray<z.ZodString>>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"device">;
      vendor: z.ZodOptional<z.ZodString>;
      drivers: z.ZodOptional<z.ZodArray<z.ZodString>>;
      models: z.ZodOptional<z.ZodArray<z.ZodString>>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"icon">;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>], "type">]>>>;
    constants: z.ZodDefault<z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>>;
    account: z.ZodOptional<z.ZodEnum<{
      optional: "optional";
      required: "required";
    }>>;
    adopt: z.ZodDefault<z.ZodUnion<readonly [z.ZodEnum<{
      owner: "owner";
      automatic: "automatic";
    }>, z.ZodObject<{
      module: z.ZodString;
    }, z.core.$strict>]>>;
  }, z.core.$strict>], "use">], "kind">;
  readonly driver: z.ZodObject<{
    transport: z.ZodString;
    models: z.ZodDefault<z.ZodArray<z.ZodString>>;
    modelCodes: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    match: z.ZodDefault<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
      path: z.ZodString;
      equals: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>;
    }, z.core.$strict>, z.ZodObject<{
      path: z.ZodString;
      exists: z.ZodLiteral<true>;
    }, z.core.$strict>, z.ZodObject<{
      path: z.ZodString;
      oneOf: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>;
    }, z.core.$strict>, z.ZodObject<{
      path: z.ZodString;
      startsWith: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
      path: z.ZodString;
      endsWith: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
      path: z.ZodString;
      contains: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>;
    }, z.core.$strict>, z.ZodObject<{
      path: z.ZodString;
      min: z.ZodOptional<z.ZodNumber>;
      max: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strict>]>>>;
    modelSeries: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
    kind: z.ZodEnum<{
      serial: "serial";
      code: "code";
      matter: "matter";
      infrared: "infrared";
      declarative: "declarative";
      mqtt: "mqtt";
      modbus: "modbus";
      bluetooth: "bluetooth";
    }>;
    defaultIcon: z.ZodOptional<z.ZodString>;
    webPagePort: z.ZodOptional<z.ZodInt>;
    webPagePath: z.ZodOptional<z.ZodString>;
    profile: z.ZodOptional<z.ZodString>;
    entry: z.ZodOptional<z.ZodString>;
    template: z.ZodOptional<z.ZodString>;
    serial: z.ZodOptional<z.ZodObject<{
      baudRate: z.ZodInt;
      dataBits: z.ZodDefault<z.ZodUnion<readonly [z.ZodLiteral<5>, z.ZodLiteral<6>, z.ZodLiteral<7>, z.ZodLiteral<8>]>>;
      parity: z.ZodDefault<z.ZodEnum<{
        space: "space";
        none: "none";
        even: "even";
        odd: "odd";
        mark: "mark";
      }>>;
      stopBits: z.ZodDefault<z.ZodUnion<readonly [z.ZodLiteral<1>, z.ZodLiteral<1.5>, z.ZodLiteral<2>]>>;
      flowControl: z.ZodDefault<z.ZodEnum<{
        none: "none";
        rtscts: "rtscts";
        xonxoff: "xonxoff";
      }>>;
    }, z.core.$strict>>;
    infrared: z.ZodOptional<z.ZodObject<{
      signals: z.ZodUnion<readonly [z.ZodTuple<[z.ZodLiteral<"ir">], null>, z.ZodTuple<[z.ZodLiteral<"ir">, z.ZodLiteral<"rf">], null>]>;
      receives: z.ZodBoolean;
    }, z.core.$strict>>;
    bluetoothProxy: z.ZodOptional<z.ZodObject<{
      modes: z.ZodArray<z.ZodEnum<{
        active: "active";
        passive: "passive";
      }>>;
    }, z.core.$strict>>;
    options: z.ZodOptional<z.ZodString>;
    id: z.ZodString;
    name: z.ZodString;
  }, z.core.$strict>;
  readonly options: z.ZodObject<{
    constants: z.ZodDefault<z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>>;
    fields: z.ZodDefault<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
      key: z.ZodString;
      use: z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodDiscriminatedUnion<[z.ZodObject<{
      type: z.ZodLiteral<"text">;
      placeholder: z.ZodOptional<z.ZodString>;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      minLength: z.ZodOptional<z.ZodInt>;
      maxLength: z.ZodDefault<z.ZodInt>;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"secret">;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      minLength: z.ZodOptional<z.ZodInt>;
      maxLength: z.ZodDefault<z.ZodInt>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"number">;
      min: z.ZodOptional<z.ZodNumber>;
      max: z.ZodOptional<z.ZodNumber>;
      isInteger: z.ZodDefault<z.ZodBoolean>;
      unit: z.ZodOptional<z.ZodString>;
      default: z.ZodOptional<z.ZodNumber>;
      warnBelow: z.ZodOptional<z.ZodNumber>;
      warning: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"boolean">;
      default: z.ZodOptional<z.ZodBoolean>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"choice">;
      choices: z.ZodArray<z.ZodObject<{
        value: z.ZodString;
        label: z.ZodString;
      }, z.core.$strict>>;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"list">;
      placeholder: z.ZodOptional<z.ZodString>;
      minItems: z.ZodDefault<z.ZodInt>;
      maxItems: z.ZodDefault<z.ZodInt>;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"entity">;
      domains: z.ZodOptional<z.ZodArray<z.ZodEnum<{
        number: "number";
        light: "light";
        switch: "switch";
        sensor: "sensor";
        binary_sensor: "binary_sensor";
        cover: "cover";
        lock: "lock";
        climate: "climate";
        media_player: "media_player";
        camera: "camera";
        button: "button";
        event: "event";
        update: "update";
        lawn_mower: "lawn_mower";
        select: "select";
        time: "time";
        vacuum: "vacuum";
        fan: "fan";
        device_tracker: "device_tracker";
        geo_location: "geo_location";
        image: "image";
        custom: "custom";
        alias: "alias";
      }>>>;
      capabilities: z.ZodOptional<z.ZodArray<z.ZodString>>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"device">;
      vendor: z.ZodOptional<z.ZodString>;
      drivers: z.ZodOptional<z.ZodArray<z.ZodString>>;
      models: z.ZodOptional<z.ZodArray<z.ZodString>>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"icon">;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>], "type">]>>>;
    polling: z.ZodOptional<z.ZodObject<{
      default: z.ZodInt;
      min: z.ZodDefault<z.ZodInt>;
      max: z.ZodDefault<z.ZodInt>;
      warnBelow: z.ZodOptional<z.ZodInt>;
    }, z.core.$strict>>;
  }, z.core.$strict>;
  readonly profile: z.ZodObject<{
    subscriptions: z.ZodDefault<z.ZodArray<z.ZodObject<{
      op: z.ZodString;
      args: z.ZodDefault<z.ZodRecord<z.ZodString, z.ZodType<TemplateValue, unknown, z.core.$ZodTypeInternals<TemplateValue, unknown>>>>;
    }, z.core.$strict>>>;
    device: z.ZodOptional<z.ZodObject<{
      swVersion: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
      hwVersion: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
    }, z.core.$strict>>;
    entities: z.ZodArray<z.ZodObject<{
      domain: z.ZodEnum<{
        number: "number";
        image: "image";
        light: "light";
        switch: "switch";
        sensor: "sensor";
        binary_sensor: "binary_sensor";
        cover: "cover";
        lock: "lock";
        climate: "climate";
        media_player: "media_player";
        camera: "camera";
        button: "button";
        event: "event";
        update: "update";
        lawn_mower: "lawn_mower";
        select: "select";
        time: "time";
        vacuum: "vacuum";
        fan: "fan";
        device_tracker: "device_tracker";
        geo_location: "geo_location";
        custom: "custom";
        alias: "alias";
      }>;
      key: z.ZodString;
      index: z.ZodOptional<z.ZodInt>;
      renamedFrom: z.ZodOptional<z.ZodArray<z.ZodString>>;
      name: z.ZodOptional<z.ZodString>;
      icon: z.ZodOptional<z.ZodString>;
      capabilities: z.ZodRecord<z.ZodEnum<{
        number: "number";
        cover: "cover";
        lock: "lock";
        media_player: "media_player";
        camera: "camera";
        button: "button";
        event: "event";
        update: "update";
        lawn_mower: "lawn_mower";
        select: "select";
        calendar: "calendar";
        vacuum: "vacuum";
        fan: "fan";
        image: "image";
        custom: "custom";
        on_off: "on_off";
        level: "level";
        color_hs: "color_hs";
        color_temp: "color_temp";
        effect: "effect";
        thermostat: "thermostat";
        sensor_numeric: "sensor_numeric";
        sensor_binary: "sensor_binary";
        sensor_text: "sensor_text";
        time_of_day: "time_of_day";
        date: "date";
        datetime: "datetime";
        location: "location";
      }> & z.core.$partial, z.ZodType<JsonObject, unknown, z.core.$ZodTypeInternals<JsonObject, unknown>>>;
      state: z.ZodRecord<z.ZodEnum<{
        number: "number";
        cover: "cover";
        lock: "lock";
        media_player: "media_player";
        camera: "camera";
        button: "button";
        event: "event";
        update: "update";
        lawn_mower: "lawn_mower";
        select: "select";
        calendar: "calendar";
        vacuum: "vacuum";
        fan: "fan";
        image: "image";
        custom: "custom";
        on_off: "on_off";
        level: "level";
        color_hs: "color_hs";
        color_temp: "color_temp";
        effect: "effect";
        thermostat: "thermostat";
        sensor_numeric: "sensor_numeric";
        sensor_binary: "sensor_binary";
        sensor_text: "sensor_text";
        time_of_day: "time_of_day";
        date: "date";
        datetime: "datetime";
        location: "location";
      }> & z.core.$partial, z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
        path: z.ZodString;
        bits: z.ZodOptional<z.ZodTuple<[z.ZodInt, z.ZodInt], null>>;
        base: z.ZodOptional<z.ZodUnion<readonly [z.ZodLiteral<10>, z.ZodLiteral<16>]>>;
        equals: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        present: z.ZodLiteral<true>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        bits: z.ZodOptional<z.ZodTuple<[z.ZodInt, z.ZodInt], null>>;
        base: z.ZodOptional<z.ZodUnion<readonly [z.ZodLiteral<10>, z.ZodLiteral<16>]>>;
        map: z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>;
        default: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        bits: z.ZodOptional<z.ZodTuple<[z.ZodInt, z.ZodInt], null>>;
        base: z.ZodOptional<z.ZodUnion<readonly [z.ZodLiteral<10>, z.ZodLiteral<16>]>>;
      }, z.core.$strict>]>, z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
        path: z.ZodString;
        bits: z.ZodOptional<z.ZodTuple<[z.ZodInt, z.ZodInt], null>>;
        base: z.ZodOptional<z.ZodUnion<readonly [z.ZodLiteral<10>, z.ZodLiteral<16>]>>;
        equals: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        present: z.ZodLiteral<true>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        bits: z.ZodOptional<z.ZodTuple<[z.ZodInt, z.ZodInt], null>>;
        base: z.ZodOptional<z.ZodUnion<readonly [z.ZodLiteral<10>, z.ZodLiteral<16>]>>;
        map: z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>;
        default: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        bits: z.ZodOptional<z.ZodTuple<[z.ZodInt, z.ZodInt], null>>;
        base: z.ZodOptional<z.ZodUnion<readonly [z.ZodLiteral<10>, z.ZodLiteral<16>]>>;
      }, z.core.$strict>]>>]>>>;
      commands: z.ZodDefault<z.ZodRecord<z.ZodString, z.ZodObject<{
        op: z.ZodString;
        args: z.ZodDefault<z.ZodRecord<z.ZodString, z.ZodType<TemplateValue, unknown, z.core.$ZodTypeInternals<TemplateValue, unknown>>>>;
      }, z.core.$strict>>>;
      attributes: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
        path: z.ZodString;
        bits: z.ZodOptional<z.ZodTuple<[z.ZodInt, z.ZodInt], null>>;
        base: z.ZodOptional<z.ZodUnion<readonly [z.ZodLiteral<10>, z.ZodLiteral<16>]>>;
        equals: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        present: z.ZodLiteral<true>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        bits: z.ZodOptional<z.ZodTuple<[z.ZodInt, z.ZodInt], null>>;
        base: z.ZodOptional<z.ZodUnion<readonly [z.ZodLiteral<10>, z.ZodLiteral<16>]>>;
        map: z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>;
        default: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        bits: z.ZodOptional<z.ZodTuple<[z.ZodInt, z.ZodInt], null>>;
        base: z.ZodOptional<z.ZodUnion<readonly [z.ZodLiteral<10>, z.ZodLiteral<16>]>>;
      }, z.core.$strict>]>, z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
        path: z.ZodString;
        bits: z.ZodOptional<z.ZodTuple<[z.ZodInt, z.ZodInt], null>>;
        base: z.ZodOptional<z.ZodUnion<readonly [z.ZodLiteral<10>, z.ZodLiteral<16>]>>;
        equals: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        present: z.ZodLiteral<true>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        bits: z.ZodOptional<z.ZodTuple<[z.ZodInt, z.ZodInt], null>>;
        base: z.ZodOptional<z.ZodUnion<readonly [z.ZodLiteral<10>, z.ZodLiteral<16>]>>;
        map: z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>;
        default: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>;
      }, z.core.$strict>, z.ZodObject<{
        path: z.ZodString;
        bits: z.ZodOptional<z.ZodTuple<[z.ZodInt, z.ZodInt], null>>;
        base: z.ZodOptional<z.ZodUnion<readonly [z.ZodLiteral<10>, z.ZodLiteral<16>]>>;
      }, z.core.$strict>]>>]>>>;
      unitOfMeasurement: z.ZodOptional<z.ZodString>;
      deviceClass: z.ZodOptional<z.ZodString>;
      stateClass: z.ZodOptional<z.ZodEnum<{
        measurement: "measurement";
        total: "total";
        total_increasing: "total_increasing";
      }>>;
      displayPrecision: z.ZodOptional<z.ZodInt>;
      display: z.ZodOptional<z.ZodObject<{
        unit: z.ZodOptional<z.ZodString>;
        decimals: z.ZodOptional<z.ZodInt>;
      }, z.core.$strict>>;
      link: z.ZodOptional<z.ZodObject<{
        matter: z.ZodOptional<z.ZodObject<{
          endpoint: z.ZodInt;
          cluster: z.ZodInt;
          attribute: z.ZodInt;
        }, z.core.$strict>>;
      }, z.core.$strict>>;
      isEnabledByDefault: z.ZodOptional<z.ZodBoolean>;
      stream: z.ZodOptional<z.ZodObject<{
        source: z.ZodString;
        args: z.ZodDefault<z.ZodType<JsonObject, unknown, z.core.$ZodTypeInternals<JsonObject, unknown>>>;
      }, z.core.$strict>>;
      image: z.ZodOptional<z.ZodObject<{
        path: z.ZodString;
        contentType: z.ZodEnum<{
          "image/svg+xml": "image/svg+xml";
          "image/png": "image/png";
          "image/jpeg": "image/jpeg";
        }>;
        encoding: z.ZodDefault<z.ZodEnum<{
          utf8: "utf8";
          base64: "base64";
        }>>;
        minIntervalMs: z.ZodDefault<z.ZodInt>;
      }, z.core.$strict>>;
    }, z.core.$strict>>;
    infrared: z.ZodOptional<z.ZodObject<{
      signals: z.ZodUnion<readonly [z.ZodTuple<[z.ZodLiteral<"ir">], null>, z.ZodTuple<[z.ZodLiteral<"ir">, z.ZodLiteral<"rf">], null>]>;
      receives: z.ZodBoolean;
    }, z.core.$strict>>;
    bluetoothProxy: z.ZodOptional<z.ZodObject<{
      modes: z.ZodArray<z.ZodEnum<{
        active: "active";
        passive: "passive";
      }>>;
    }, z.core.$strict>>;
  }, z.core.$strict>;
  readonly card: z.ZodObject<{
    id: z.ZodString;
    name: z.ZodString;
    description: z.ZodOptional<z.ZodString>;
    icon: z.ZodString;
    sizes: z.ZodArray<z.ZodEnum<{
      small: "small";
      wide: "wide";
      medium: "medium";
      large: "large";
    }>>;
    padding: z.ZodDefault<z.ZodEnum<{
      default: "default";
      none: "none";
    }>>;
    options: z.ZodDefault<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
      key: z.ZodString;
      use: z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodDiscriminatedUnion<[z.ZodObject<{
      type: z.ZodLiteral<"text">;
      placeholder: z.ZodOptional<z.ZodString>;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      minLength: z.ZodOptional<z.ZodInt>;
      maxLength: z.ZodDefault<z.ZodInt>;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"secret">;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      minLength: z.ZodOptional<z.ZodInt>;
      maxLength: z.ZodDefault<z.ZodInt>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"number">;
      min: z.ZodOptional<z.ZodNumber>;
      max: z.ZodOptional<z.ZodNumber>;
      isInteger: z.ZodDefault<z.ZodBoolean>;
      unit: z.ZodOptional<z.ZodString>;
      default: z.ZodOptional<z.ZodNumber>;
      warnBelow: z.ZodOptional<z.ZodNumber>;
      warning: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"boolean">;
      default: z.ZodOptional<z.ZodBoolean>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"choice">;
      choices: z.ZodArray<z.ZodObject<{
        value: z.ZodString;
        label: z.ZodString;
      }, z.core.$strict>>;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"list">;
      placeholder: z.ZodOptional<z.ZodString>;
      minItems: z.ZodDefault<z.ZodInt>;
      maxItems: z.ZodDefault<z.ZodInt>;
      pattern: z.ZodOptional<z.ZodString>;
      patternMessage: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"entity">;
      domains: z.ZodOptional<z.ZodArray<z.ZodEnum<{
        number: "number";
        light: "light";
        switch: "switch";
        sensor: "sensor";
        binary_sensor: "binary_sensor";
        cover: "cover";
        lock: "lock";
        climate: "climate";
        media_player: "media_player";
        camera: "camera";
        button: "button";
        event: "event";
        update: "update";
        lawn_mower: "lawn_mower";
        select: "select";
        time: "time";
        vacuum: "vacuum";
        fan: "fan";
        device_tracker: "device_tracker";
        geo_location: "geo_location";
        image: "image";
        custom: "custom";
        alias: "alias";
      }>>>;
      capabilities: z.ZodOptional<z.ZodArray<z.ZodString>>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"device">;
      vendor: z.ZodOptional<z.ZodString>;
      drivers: z.ZodOptional<z.ZodArray<z.ZodString>>;
      models: z.ZodOptional<z.ZodArray<z.ZodString>>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>, z.ZodObject<{
      type: z.ZodLiteral<"icon">;
      default: z.ZodOptional<z.ZodString>;
      key: z.ZodString;
      use: z.ZodOptional<z.ZodEnum<{
        latitude: "latitude";
        longitude: "longitude";
        password: "password";
        username: "username";
        host: "host";
        port: "port";
        token: "token";
        apiKey: "apiKey";
        serial: "serial";
        unitId: "unitId";
      }>>;
      label: z.ZodString;
      help: z.ZodOptional<z.ZodString>;
      isRequired: z.ZodDefault<z.ZodBoolean>;
      shownWhen: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        equals: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
      }, z.core.$strict>>;
      isLive: z.ZodOptional<z.ZodBoolean>;
      isAdvanced: z.ZodOptional<z.ZodBoolean>;
      fromAccount: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>], "type">]>>>;
    preview: z.ZodOptional<z.ZodObject<{
      options: z.ZodType<JsonObject, unknown, z.core.$ZodTypeInternals<JsonObject, unknown>>;
    }, z.core.$strict>>;
    component: z.ZodLiteral<"./card.js">;
  }, z.core.$strict>;
  readonly 'modbus-template': z.ZodObject<{
    name: z.ZodString;
    device: z.ZodDefault<z.ZodString>;
    port: z.ZodDefault<z.ZodInt>;
    unitId: z.ZodDefault<z.ZodInt>;
    wordOrder: z.ZodDefault<z.ZodEnum<{
      low: "low";
      high: "high";
    }>>;
    pollSeconds: z.ZodDefault<z.ZodInt>;
    entities: z.ZodArray<z.ZodObject<{
      id: z.ZodOptional<z.ZodString>;
      name: z.ZodString;
      icon: z.ZodOptional<z.ZodString>;
      domain: z.ZodEnum<{
        number: "number";
        light: "light";
        switch: "switch";
        sensor: "sensor";
        binary_sensor: "binary_sensor";
        button: "button";
        select: "select";
      }>;
      capabilities: z.ZodRecord<z.ZodEnum<{
        number: "number";
        button: "button";
        select: "select";
        on_off: "on_off";
        level: "level";
        sensor_numeric: "sensor_numeric";
        sensor_binary: "sensor_binary";
        sensor_text: "sensor_text";
      }> & z.core.$partial, z.ZodObject<{
        read: z.ZodOptional<z.ZodObject<{
          function: z.ZodUnion<readonly [z.ZodLiteral<1>, z.ZodLiteral<2>, z.ZodLiteral<3>, z.ZodLiteral<4>]>;
          address: z.ZodUnion<readonly [z.ZodInt, z.ZodString]>;
          type: z.ZodOptional<z.ZodEnum<{
            string: "string";
            u16: "u16";
            s16: "s16";
            u32: "u32";
            s32: "s32";
            f32: "f32";
          }>>;
          count: z.ZodOptional<z.ZodInt>;
          bit: z.ZodOptional<z.ZodInt>;
          scale: z.ZodOptional<z.ZodNumber>;
          unit: z.ZodOptional<z.ZodString>;
          options: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
        }, z.core.$strict>>;
        write: z.ZodOptional<z.ZodObject<{
          function: z.ZodUnion<readonly [z.ZodLiteral<5>, z.ZodLiteral<6>, z.ZodLiteral<15>, z.ZodLiteral<16>]>;
          address: z.ZodOptional<z.ZodUnion<readonly [z.ZodInt, z.ZodString]>>;
          on: z.ZodOptional<z.ZodUnion<readonly [z.ZodInt, z.ZodString]>>;
          off: z.ZodOptional<z.ZodUnion<readonly [z.ZodInt, z.ZodString]>>;
          min: z.ZodOptional<z.ZodNumber>;
          max: z.ZodOptional<z.ZodNumber>;
          step: z.ZodOptional<z.ZodNumber>;
          value: z.ZodOptional<z.ZodUnion<readonly [z.ZodInt, z.ZodString]>>;
        }, z.core.$strict>>;
      }, z.core.$strict>>;
    }, z.core.$strict>>;
  }, z.core.$strict>;
};
/** The names of the files a JSON Schema is written for. */
export type BundleFileName = keyof typeof BUNDLE_FILE_SCHEMAS;
/**
 * One file's JSON Schema, with room for the `$schema` that points at it.
 *
 * @param name - The file.
 * @returns The JSON Schema.
 */
export declare function jsonSchemaOf(name: BundleFileName): Record<string, unknown>;
//#endregion