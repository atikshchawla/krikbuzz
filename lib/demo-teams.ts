export const home = {
  name: "Mumbai",
  players: [
    "Ari Shah", "Dev Rai", "Neil Sen", "Adi Kale", "Sam Bose", "Jay Roy",
    "Kiran Das", "Ira Dhar", "Hari Pal", "Nikhil Nath", "Vik Seth",
  ],
};
export const away = {
  name: "Chennai",
  players: [
    "Tej Nair", "Aman Gill", "Ash Singh", "Naveen Rao", "Sahil Dev", "Ram Ali",
    "Akash Lal", "Yash Sah", "Parth Dey", "Sid Bedi", "Dhruv Jain",
  ],
};

const bengaluru = {
  name: "Bengaluru",
  players: ["Arjun Bhat", "Manish Hegde", "Naveen Gowda", "Rohan Pai", "Pranav Shetty",
    "Karthik Rao", "Dinesh Kumar", "Varun Kamath", "Aditya Naik", "Salman Khan", "Ravi Prasad"],
};
const kolkata = {
  name: "Kolkata",
  players: ["Anik Das", "Sourav Basu", "Arka Ghosh", "Ritwik Roy", "Shantanu Sen",
    "Imran Ali", "Pritam Dutta", "Abir Paul", "Akash Mitra", "Rishav Bose", "Sayan Ghosal"],
};
const delhi = {
  name: "Delhi",
  players: ["Ishaan Kapoor", "Raghav Batra", "Kabir Anand", "Harsh Mehta", "Kunal Sharma",
    "Samar Gill", "Rajat Saini", "Aarav Malhotra", "Vivek Rana", "Nitin Yadav", "Mohit Verma"],
};
const hyderabad = {
  name: "Hyderabad",
  players: ["Adil Hussain", "Vamsi Reddy", "Sai Kiran", "Rohit Varma", "Farhan Ahmed",
    "Tarun Raju", "Pradeep Rao", "Zaid Mirza", "Kiran Naidu", "Abhinav Goud", "Sandeep Yadav"],
};

export const fixtures = [
  [home, away], [bengaluru, kolkata], [delhi, hyderabad],
  [away, bengaluru], [kolkata, delhi], [hyderabad, home],
  [delhi, away], [home, kolkata], [bengaluru, hyderabad],
] as const;
