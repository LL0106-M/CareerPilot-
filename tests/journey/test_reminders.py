from datetime import UTC, datetime
from careerpilot.product_store import ProductStore


def test_due_reminders_persist_deduplicate_and_respect_owners_and_completion(tmp_path):
    from careerpilot.journey.reminders import JourneyReminders
    product = ProductStore(tmp_path / 'p.db')
    task = product.create_journey_event('alice', title='合成日程', start_at='2026-12-30T10:00:00+08:00', end_at=None, reminder_minutes=30)
    service = JourneyReminders(product)
    service.process(datetime(2026, 12, 30, 1, 29, tzinfo=UTC))
    assert service.list('alice') == []
    service.process(datetime(2026, 12, 30, 1, 31, tzinfo=UTC))
    service.process(datetime(2026, 12, 30, 1, 32, tzinfo=UTC))
    rows = service.list('alice')
    assert len(rows) == 1 and rows[0]['title'] == '合成日程'
    assert service.list('bob') == []
    assert service.acknowledge('bob', rows[0]['id']) is False
    assert service.acknowledge('alice', rows[0]['id']) is True
    service.process(datetime(2026, 12, 30, 1, 33, tzinfo=UTC))
    assert service.list('alice')[0]['read'] is True
    service = JourneyReminders(product)
    assert service.list('alice')[0]['read'] is True
    product._connection.execute("UPDATE journey_tasks SET state='已完成' WHERE id=?", (task['id'],))
    product._connection.commit()
    assert service.list('alice') == []
    product.close()
