import { Availability } from "../models/availability.js";
import { HttpError } from "../models/error.js";
import { Appointment } from "../models/appointment.js";
import mongoose from "mongoose";
import moment from "moment";

const getAvailableSlots = async (req, res, next) => {
  try {
    const { professorId } = req.params;

    // Check if professorId is valid
    if (!mongoose.Types.ObjectId.isValid(professorId)) {
      return next(new HttpError("Invalid professor ID format", 400));
    }

    // Find availability slots for the professor
    const availability = await Availability.find({
      professorId: new mongoose.Types.ObjectId(professorId),
    });

    if (!availability || availability.length === 0) {
      return next(new HttpError("No availability found for this professor", 404));
    }

    // Format the available slots using moment.js in UTC while preserving _id and ISO timestamps
    const availableSlots = availability.map((avail) => ({
      _id: avail._id,
      StartTime: moment.utc(avail.startTime).format("MMMM Do YYYY, h:mm:ss a"),
      EndTime: moment.utc(avail.endTime).format("MMMM Do YYYY, h:mm:ss a"),
      startTimeISO: avail.startTime,
      endTimeISO: avail.endTime,
    }));

    res.status(200).json({ availableSlots });
  } catch (error) {
    return next(new HttpError("Failed to fetch availability", 500));
  }
};

const bookAppointment = async (req, res, next) => {
  try {
    const { professorId, time } = req.body;
    const studentId = req.user.id;

    if (!time || !professorId) {
      return next(new HttpError("Professor ID and time are required", 400));
    }

    if (!mongoose.Types.ObjectId.isValid(professorId)) {
      return next(new HttpError("Invalid professor ID format", 400));
    }

    const formattedTime = moment(time).utc().toDate();
    if (isNaN(formattedTime.getTime())) {
      return next(new HttpError("Invalid appointment time format", 400));
    }

    // Check if professor has an available slot covering the requested time
    const availability = await Availability.findOne({
      professorId: new mongoose.Types.ObjectId(professorId),
      startTime: { $lte: formattedTime },
      endTime: { $gte: formattedTime },
    });

    if (!availability) {
      return next(new HttpError("Selected time is not available for booking", 400));
    }

    // Prevent double-booking of the exact same professor & time slot
    const existingAppointment = await Appointment.findOne({
      professorId: new mongoose.Types.ObjectId(professorId),
      time: formattedTime,
      status: "booked",
    });

    if (existingAppointment) {
      const message =
        existingAppointment.studentId.toString() === studentId.toString()
          ? "You already have an appointment for this time"
          : "This time slot is already booked by another student";
      return next(new HttpError(message, 400));
    }

    // Creating the appointment
    const appointment = new Appointment({
      studentId: new mongoose.Types.ObjectId(studentId),
      professorId: new mongoose.Types.ObjectId(professorId),
      time: formattedTime,
    });

    await appointment.save();

    const formattedAppointmentTime = moment
      .utc(appointment.time)
      .format("MMMM Do YYYY, h:mm:ss a");

    res.status(201).json({
      message: "Appointment booked successfully",
      appointment: {
        _id: appointment._id,
        studentId: appointment.studentId,
        professorId: appointment.professorId,
        time: formattedAppointmentTime,
        timeISO: appointment.time,
        status: appointment.status,
      },
    });
  } catch (error) {
    console.error("Error booking appointment:", error);
    return next(new HttpError("Failed to book appointment", 500));
  }
};

const getStudentAppointments = async (req, res, next) => {
  try {
    const studentId = req.user.id;

    // Fetch all booked appointments for the student
    const appointments = await Appointment.find({
      studentId: new mongoose.Types.ObjectId(studentId),
      status: "booked",
    }).populate("professorId", "name");

    if (!appointments || appointments.length === 0) {
      return next(new HttpError("You have no pending appointments", 404));
    }

    const formattedAppointments = appointments.map((appointment) => ({
      _id: appointment._id,
      professor: appointment.professorId?.name || "Unknown",
      appointmentTime: moment.utc(appointment.time).format("MMMM Do YYYY, h:mm:ss a"),
      status: appointment.status,
    }));

    res.status(200).json({
      message: "Your upcoming appointments:",
      appointments: formattedAppointments,
    });
  } catch (error) {
    console.error("Error fetching appointments:", error);
    return next(new HttpError("Failed to retrieve appointments", 500));
  }
};

export { getAvailableSlots, bookAppointment, getStudentAppointments };
