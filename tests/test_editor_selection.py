import unittest

from editor import combine_selection


class SelectionTest(unittest.TestCase):
    def test_box_and_control_click_share_one_selection(self):
        first, second, third = ("device", 0), ("device", 1), ("device", 2)
        selection = combine_selection(set(), {first, second, ("device-label", 0)})
        self.assertEqual(selection, {first, second})
        selection = combine_selection(selection, {("device-label", 1)}, toggle=True)
        self.assertEqual(selection, {first})
        selection = combine_selection(selection, {first, second, third}, toggle=True)
        self.assertEqual(selection, {second, third})
        self.assertEqual(combine_selection(selection, {first}), {first})

    def test_labels_can_be_selected_independently(self):
        device, label, note = ("device", 0), ("device-label", 0), ("note", 2)
        self.assertEqual(combine_selection({device}, {label}), {label})
        self.assertEqual(combine_selection({label, note}, {device}, toggle=True), {note})
