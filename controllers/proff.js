import { HttpError } from "../models/error.js";
import { Availability } from "../models/availability.js";
import { Appointment } from "../models/appointment.js";
import moment from "moment";
import mongoose from "mongoose";

// Controller to set availability
const setAvailability = async (req, res, next) => {
  try {
    const { startTime, endTime } = req.body;

    if (!req.user || !req.user.id) {
      return next(new HttpError("No professor ID found", 400));
    }

    if (!startTime || !endTime) {
      return next(new HttpError("Start time and end time are required", 400));
    }

    const start = new Date(startTime);
    const end = new Date(endTime);

    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      return next(new HttpError("Invalid date format for startTime or endTime", 400));
    }

    // Ensure startTime is before endTime
    if (start >= end) {
      return next(new HttpError("Start time must be before end time", 400));
    }

    // Check for overlapping availability
    const existingAvailability = await Availability.findOne({
      professorId: req.user.id,
      startTime: { $lt: end },
      endTime: { $gt: start },
    });

    if (existingAvailability) {
      return next(new HttpError("This time slot is already added for you professor", 400));
    }

    // Create new availability entry
    const availability = new Availability({
      professorId: req.user.id,
      startTime: start,
      endTime: end,
    });

    await availability.save();

    const formattedStartTime = moment.utc(availability.startTime).format("MMMM Do YYYY, h:mm:ss a");
    const formattedEndTime = moment.utc(availability.endTime).format("MMMM Do YYYY, h:mm:ss a");

    res.status(201).json({
      message: "Availability added successfully",
      availability: {
        ...availability.toObject(),
        startTime: formattedStartTime,
        endTime: formattedEndTime,
        startTimeISO: availability.startTime,
        endTimeISO: availability.endTime,
      },
    });
  } catch (error) {
    console.log(error);
    return next(new HttpError("Adding availability failed", 500));
  }
};

// Controller to update an existing free availability slot in-place without removing it from DB
const updateAvailability = async (req, res, next) => {
  try {
    const { slotId } = req.params;
    const { startTime, endTime } = req.body;
    const professorId = req.user?.id;

    if (!professorId) {
      return next(new HttpError("No professor ID found", 400));
    }

    if (!slotId || !mongoose.Types.ObjectId.isValid(slotId)) {
      return next(new HttpError("Invalid or missing availability slot ID", 400));
    }

    if (!startTime || !endTime) {
      return next(new HttpError("Start time and end time are required", 400));
    }

    const newStart = new Date(startTime);
    const newEnd = new Date(endTime);

    if (isNaN(newStart.getTime()) || isNaN(newEnd.getTime())) {
      return next(new HttpError("Invalid date format for startTime or endTime", 400));
    }

    if (newStart >= newEnd) {
      return next(new HttpError("Start time must be before end time", 400));
    }

    // Find the existing slot owned by this professor
    const slot = await Availability.findOne({
      _id: new mongoose.Types.ObjectId(slotId),
      professorId: new mongoose.Types.ObjectId(professorId),
    });

    if (!slot) {
      return next(new HttpError("Availability slot not found", 404));
    }

    // Ensure the slot is still free (no active booked appointments inside the existing window)
    const bookedAppointment = await Appointment.findOne({
      professorId: new mongoose.Types.ObjectId(professorId),
      status: "booked",
      time: { $gte: slot.startTime, $lte: slot.endTime },
    });

    if (bookedAppointment) {
      return next(
        new HttpError("Cannot update this slot because it already has a booked appointment", 400)
      );
    }

    // Ensure the updated timing does not overlap any other slot for this professor
    const overlappingSlot = await Availability.findOne({
      _id: { $ne: slot._id },
      professorId: new mongoose.Types.ObjectId(professorId),
      startTime: { $lt: newEnd },
      endTime: { $gt: newStart },
    });

    if (overlappingSlot) {
      return next(new HttpError("Updated timing overlaps with an existing availability slot", 400));
    }

    // Update the existing document in-place without removing it from the database
    slot.startTime = newStart;
    slot.endTime = newEnd;
    await slot.save();

    const formattedStartTime = moment.utc(slot.startTime).format("MMMM Do YYYY, h:mm:ss a");
    const formattedEndTime = moment.utc(slot.endTime).format("MMMM Do YYYY, h:mm:ss a");

    res.status(200).json({
      message: "Availability slot updated successfully",
      availability: {
        ...slot.toObject(),
        startTime: formattedStartTime,
        endTime: formattedEndTime,
        startTimeISO: slot.startTime,
        endTimeISO: slot.endTime,
      },
    });
  } catch (error) {
    console.error("Error updating availability:", error);
    return next(new HttpError("Updating availability failed", 500));
  }
};

const cancelAppointments = async (req, res, next) => {
  try {
    const { studentId } = req.params;
    const professorId = req.user.id;

    // Ensuring professor is authenticated and studentId is provided
    if (!studentId || !mongoose.Types.ObjectId.isValid(studentId)) {
      return next(new HttpError("Invalid or missing student ID", 400));
    }

    // Finding the appointments between this professor and student
    const appointments = await Appointment.find({
      studentId: new mongoose.Types.ObjectId(studentId),
      professorId: new mongoose.Types.ObjectId(professorId),
      status: "booked",
    });

    if (!appointments || appointments.length === 0) {
      return next(new HttpError("No appointments found to cancel", 404));
    }

    // Updating the status of all appointments to "cancelled"
    await Appointment.updateMany(
      {
        studentId: new mongoose.Types.ObjectId(studentId),
        professorId: new mongoose.Types.ObjectId(professorId),
        status: "booked",
      },
      { status: "cancelled" },
      { runValidators: true }
    );

    res.status(200).json({
      message: `All appointments between professor ${professorId} and student ${studentId} have been cancelled.`,
    });
  } catch (error) {
    console.error("Error cancelling appointments:", error);
    return next(new HttpError("Failed to cancel appointments", 500));
  }
};

export { setAvailability, updateAvailability, cancelAppointments };
