/**
 * MQTT in the Add device wizard: it has no steps of its own. Devices on the house's MQTT broker
 * arrive by themselves once they publish, so the wizard says where to look and closes.
 */
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { buttonFace } from '@nebulahome/ui';

import type { BrokerFlowProps } from '@/routes/library/add-device/kinds/broker/props';
import { ContinueButton, StepFooter, StepHead } from '@/routes/library/add-device/wizard-parts';

/**
 * Renders MQTT's only step.
 *
 * @param props - See {@link BrokerFlowProps}.
 * @returns The step.
 */
export function MqttFlow(props: BrokerFlowProps) {
  const { t } = useTranslation();
  const mqtt = t('library.addDevice.broker.mqtt', 'MQTT');

  return (
    <>
      <StepHead
        steps={[...props.leading, mqtt]}
        current={props.leading.length}
        title={mqtt}
        description={t(
          'library.addDevice.broker.mqttNote',
          'Devices on MQTT are added by themselves once they publish to the house’s broker. Point the device at it; its address and login are on the MQTT page.',
        )}
      />
      <StepFooter host={props.footer} onBack={props.onBack}>
        {props.opening === null ? (
          <Link
            to="/brokers/mqtt"
            onClick={props.onDone}
            className={buttonFace({ variant: 'ghost', size: 'medium' })}
          >
            {t('library.addDevice.broker.openMqtt', 'Open MQTT')}
          </Link>
        ) : null}
        <ContinueButton onClick={props.onDone} label={t('common.close', 'Close')} icon="check" />
      </StepFooter>
    </>
  );
}
